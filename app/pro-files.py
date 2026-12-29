"""Offline document and symbol helpers. Never import project modules."""
import sys, os, json, io, zipfile, contextlib, subprocess
from pathlib import Path

def start_symbols():
    from solidlsp.language_servers import jedi_server
    from serena.cli import top_level
    original = jedi_server.ProcessLaunchInfo

    def launch(cmd, **kwargs):
        if cmd != 'jedi-language-server':
            raise ValueError('Unknown language server')
        return original(cmd=[sys.executable,'-B','-c','from jedi_language_server.cli import cli;cli()'], **kwargs)

    jedi_server.ProcessLaunchInfo = launch
    sys.argv = ['serena', *sys.argv[2:]]
    top_level()

def ocr(p, page):
    import tesserocr
    from PIL import Image, ImageOps
    Image.MAX_IMAGE_PIXELS = 24000000
    pages = 1
    if p.suffix.lower() == '.pdf':
        import pypdfium2 as pdf
        doc = pdf.PdfDocument(p)
        # Without this a filled form is read as an empty one.
        if doc.get_formtype():
            doc.init_forms()
        pages = len(doc)
        if not (1 <= page <= pages):
            raise ValueError('page')
        part = doc[page - 1]
        width, height = part.get_size()
        if min(width, height) <= 0 or max(width, height)>20000:
            raise ValueError('size')
        scale = min(3, 5200/max(width,height), (16000000/(width * height))**0.5)
        image = part.render(scale=scale).to_pil().convert('RGB')
    else:
        im = Image.open(p)
        if im.width*im.height > 24000000:
            raise ValueError('size')
        pages = getattr(im, 'n_frames', 1)
        if not (1 <= page <= pages):
            raise ValueError('page')
        im.seek(page-1)
        image = ImageOps.exif_transpose(im).convert('RGB')
    if min(image.size)<400 and max(image.size)<2500:
        image=image.resize((image.width*2,image.height*2))
    with tesserocr.PyTessBaseAPI(path=os.environ['TESSDATA_PREFIX'],lang='eng',psm=tesserocr.PSM.AUTO) as api:
        api.SetImage(image)
        text = (api.GetUTF8Text() or '').strip()
        if api.MeanTextConf() < 86:
            sys.path.insert(0, str(Path(__file__).resolve().parent))
            import clear_picture
            text = clear_picture.read(api, image)
        if not text:
            api.SetPageSegMode(tesserocr.PSM.SPARSE_TEXT)
            api.SetImage(image)
            text = (api.GetUTF8Text() or '').strip()
        score = api.MeanTextConf()
    return dict(text=text[:7200], page=page, pages=pages, confidence=score, partial=len(text)>7200)

def convert(p, page):
    if p.suffix.lower() not in ['.xlsx','.pptx','.docx','.pdf']:
        raise ValueError('format')
    if p.suffix.lower()!='.pdf':
        with zipfile.ZipFile(p) as archive:
            if len(archive.infolist())>3000 or sum(m.file_size for m in archive.infolist())>64000000:
                raise ValueError('large')
    import socket
    def offline(*args, **kwargs):
        raise OSError('Remote resources are disabled')
    socket.socket.connect = offline
    socket.create_connection = offline
    from markitdown import MarkItDown
    with contextlib.redirect_stdout(io.StringIO()):
        result = MarkItDown(enable_plugins=False).convert_local(str(p))
    data = result.text_content.strip()
    if page < 1 or page > max(1, (len(data)+2999)//3000):
        raise ValueError('page')
    return dict(text=data[(page-1)*3000:page*3000], section=page, sections=max(1,(len(data)+2999)//3000),partial=len(data)>3000)

def audit(p):
    from bandit.core.config import BanditConfig
    from bandit.core.manager import BanditManager
    runner = BanditManager(BanditConfig(), 'file', quiet=True)
    runner.discover_files([str(p)])
    runner.run_tests()
    if runner.get_skipped():
        raise ValueError('parse')
    findings = runner.get_issue_list()
    return dict(total=len(findings),findings=[
        dict(rule=x.test_id,line=x.lineno,severity=x.severity,description=x.text[:210])
        for x in findings[:12]],partial=len(findings)>12)

if __name__ == '__main__':
    if sys.argv[1]=='symbols':
        start_symbols()
    else:
        try:
            inp=json.loads(sys.stdin.buffer.read().decode('utf-8'))
            p=Path(inp['path'])
            action=inp['action']
            page=int(inp.get('page',1))
            data=ocr(p,page) if action=='ocr' else convert(p,page) if action=='convert' else audit(p)
            print(json.dumps(data,ensure_ascii=True))
        except Exception as e:
            print(json.dumps({'error':type(e).__name__}))

