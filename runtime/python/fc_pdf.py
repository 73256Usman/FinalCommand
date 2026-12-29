"""Changes to a PDF that is there: its pages, its form, a signature, its size, and private text that has to go. Used by fc_pro.py.
The whole result is made in memory first, so a step that fails never leaves half a file."""
import io
import json
import os
import re
import unicodedata
from pathlib import Path

CHANGES = ("keep_pages", "remove_pages", "split", "rotate", "fill_form", "add_picture", "shrink", "black_out")
LARGEST = 400 << 20


class Stop(Exception):
    """Something the person or the model can put right. Nothing was written."""


# ---- Pages ----
def _pages(said, total, what="pages"):
    """"1-3, 7, last" as positions from 0, in the order in which they were said."""
    out = []
    for part in _parts(said):
        s = re.sub(r"^(?:pages?|pp?\.?|seiten?)\s*(?=\S)", "", part.strip().lower())
        s = re.sub(r"\s*(?:–|—|\bto\b|\bthrough\b|\bbis\b)\s*", "-", s)
        near = re.fullmatch(r"(first|last)\s+(\d+)(?:\s*pages?)?", s)
        if s in ("all", "every", "*"):
            got = range(1, total + 1)
        elif s in ("odd", "even"):
            got = range(1 if s == "odd" else 2, total + 1, 2)
        elif near:
            n = min(int(near[2]), total)
            got = range(1, n + 1) if near[1] == "first" else range(total - n + 1, total + 1)
        else:
            m = re.fullmatch(r"(\d+|first|last)(?:\s*(-)\s*(\d+|last|end)?)?(?:\s*pages?)?", s)
            if not m:
                raise Stop(f'"{part}" names no pages. Give {what} like "1-3, 7" or "last". The file has {total} pages.')
            number = lambda x: 1 if x == "first" else total if x in ("last", "end") else int(x)
            a = number(m[1])
            b = number(m[3]) if m[3] else total if m[2] else a
            for n in (a, b):
                if not 1 <= n <= total:
                    raise Stop(f"There is no page {n}. The file has {total} page{'s' * (total != 1)}.")
            got = range(a, b + 1) if a <= b else range(a, b - 1, -1)
        out += [n - 1 for n in got]
    return out


def _parts(said):
    if isinstance(said, (list, tuple)):
        said = ",".join(str(x) for x in said)
    if isinstance(said, float) and said.is_integer():
        said = int(said)
    return [p for p in re.split(r"\s*[,;+&]\s*|\s+and\s+|\s+und\s+", str(said if said is not None else "").strip().strip("[]")) if p.strip()]


def _spans(pages):
    """[0, 1, 2, 6] as "1-3, 7"."""
    out = []
    for n in pages:
        if out and n == out[-1][1] + 1:
            out[-1][1] = n
        else:
            out.append([n, n])
    return ", ".join(f"{a + 1}" if a == b else f"{a + 1}-{b + 1}" for a, b in out)


# ---- Files ----
def _raw(path):
    if not path.is_file():
        raise Stop(f"File not found: {path}.")
    if path.stat().st_size > LARGEST:
        raise Stop("This PDF is larger than 400 MB, which is too much for this step.")
    raw = path.read_bytes()
    if b"%PDF" not in raw[:1024]:
        raise Stop(f"{path.name} is no PDF. To make one of a Word, text or web file, use convert_doc.")
    return raw


def _reader(raw, name):
    from pypdf import PdfReader

    try:
        r = PdfReader(io.BytesIO(raw))
        locked = r.is_encrypted and not r.decrypt("")
        some = locked or len(r.pages)
    except Exception:
        raise Stop(f"{name} is damaged and cannot be opened.") from None
    if locked:
        raise Stop(f"{name} is locked with a password. The person has to open it and save a copy without the password first. Do not ask for the password in the chat.")
    if not some:
        raise Stop(f"{name} has no pages.")
    return r


def _signed(reader):
    """A digital signature vouches for the exact bytes, so any change ends it."""
    try:
        form = reader.trailer["/Root"].get("/AcroForm")
        fields = reader.get_fields() if form else None
        return any(f.get("/FT") == "/Sig" and f.get("/V") for f in (fields or {}).values())
    except Exception:
        return False


def _bytes(writer):
    # What no page needs any more would still be in the file, such as the text of a page that was taken out.
    writer.compress_identical_objects(remove_duplicates=False, remove_unreferenced=True)
    out = io.BytesIO()
    writer.write(out)
    return out.getvalue()


def _save(out, raw):
    out.parent.mkdir(parents=True, exist_ok=True)
    # Written in place and not moved here: this is how the older file is kept for undo.
    with open(out, "wb") as f:
        f.write(raw)


def _loose(writer):
    """A link to a page that was left out would carry that whole page along, where nobody sees it."""
    from pypdf.generic import ArrayObject, NameObject

    here = {p.indirect_reference.idnum for p in writer.pages}
    for p in writer.pages:
        for k in ("/B", "/StructParents", "/PieceInfo"):
            if k in p:
                del p[k]
        kept = ArrayObject()
        for ref in p.get("/Annots") or []:
            a = ref.get_object()
            act = a.get("/A")
            act = act.get_object() if act is not None else {}
            goal = a.get("/Dest") if a.get("/Dest") is not None else act.get("/D")
            goal = goal.get_object() if goal is not None else None
            if goal is not None:
                first = goal[0] if isinstance(goal, ArrayObject) and goal else None
                if getattr(first, "idnum", None) not in here:
                    continue
            if "/P" in a:
                a[NameObject("/P")] = p.indirect_reference
            for k in ("/Popup", "/IRT", "/StructParent"):
                if k in a:
                    del a[k]
            if a.get("/Subtype") != "/Popup":
                kept.append(ref)
        if "/Annots" in p:
            p[NameObject("/Annots")] = kept


# ---- What each change does ----
def _keep_pages(job):
    r = job.reader
    pages = _pages(job.need("pages", "Say which pages"), len(r.pages))
    if job.change == "remove_pages":
        gone = set(pages)
        pages = [i for i in range(len(r.pages)) if i not in gone]
        if not pages:
            raise Stop("That would remove every page.")
        said = {"removed": _spans(sorted(gone))}
    else:
        said = {"kept": _spans(pages)}
    _save(job.out, _bytes(_with_form(r, pages)))
    return {"created": str(job.out), "pages": len(pages), "pagesBefore": len(r.pages), **said}


def _field(a):
    """The full name of a field and what it is, which often stands further up and not at its box."""
    up, name, got = a, [], {}
    for _ in range(32):
        if up.get("/T") is not None:
            name.insert(0, str(up["/T"]))
        for k in ("/FT", "/V", "/DV", "/Ff", "/DA", "/Q", "/MaxLen", "/Opt", "/TU"):
            if k in up and k not in got:
                got[k] = up[k].get_object() if hasattr(up[k], "get_object") else up[k]
        if up.get("/Parent") is None:
            break
        up = up["/Parent"].get_object()
    return name, got


def _with_form(reader, pages):
    """The fields of a form stay fields as long as the pages that hold them are there."""
    from pypdf import PdfWriter
    from pypdf.generic import ArrayObject, DictionaryObject, NameObject, TextStringObject

    w, groups = PdfWriter(), {}
    for i in pages:
        old = reader.pages[i]
        new = w.add_page(old)
        for was, now in zip(old.get("/Annots") or [], new.get("/Annots") or []):
            if now.get_object().get("/Subtype") == "/Widget":
                name, got = _field(was.get_object())
                groups.setdefault("_".join(name).replace(".", "_") or "field", (got, []))[1].append(now)
    _loose(w)
    _bookmarks(reader, w, pages)
    top = reader.trailer["/Root"].get("/AcroForm")
    if top is None or not groups:
        return w
    # Built anew: the old list of fields would bring the boxes of all other pages along.
    top, fields = top.get_object(), ArrayObject()
    for name, (got, boxes) in groups.items():
        whole = {NameObject(k): v.clone(w) for k, v in got.items()}
        whole[NameObject("/T")] = TextStringObject(name)
        for ref in boxes:
            for k in ("/Parent", "/Kids", "/T", *got):
                if k in ref.get_object():
                    del ref.get_object()[k]
        if len(boxes) == 1:
            boxes[0].get_object().update(whole)
            fields.append(boxes[0])
            continue
        parent = w._add_object(DictionaryObject({**whole, NameObject("/Kids"): ArrayObject(boxes)}))
        for ref in boxes:
            ref.get_object()[NameObject("/Parent")] = parent
        fields.append(parent)
    form = DictionaryObject({NameObject("/Fields"): fields})
    for k in ("/DR", "/DA", "/NeedAppearances"):
        if k in top:
            form[NameObject(k)] = top[k].clone(w)
    w._root_object[NameObject("/AcroForm")] = w._add_object(form)
    return w


def _bookmarks(reader, writer, pages):
    """The table of contents at the side, for the pages that are there."""
    place = {}
    for new, old in enumerate(pages):
        place.setdefault(old, new)

    def put(items, parent):
        last = parent
        for x in items:
            if isinstance(x, list):
                put(x, last)
                continue
            last = parent
            n = reader.get_destination_page_number(x)
            if n in place:
                last = writer.add_outline_item(str(x.title), place[n], parent=parent)

    try:
        put(reader.outline, None)
    except Exception:
        # A broken table of contents is no reason to refuse the pages.
        pass


def _split(job):
    r, total = job.reader, len(job.reader.pages)
    said = str(job.req.get("pages") or "").strip()
    every = re.fullmatch(r"(?:every|each|in|by)?\s*(\d+)\s*(?:pages?)?(?:\s*(?:each|per file))?", said.lower()) if re.search(r"every|each|per|by", said.lower()) else None
    if every:
        n = max(1, int(every[1]))
        groups = [list(range(a, min(a + n, total))) for a in range(0, total, n)]
    elif said and said.lower() not in ("all", "each", "every", "every page", "each page", "single"):
        groups = [_pages(p, total) for p in _parts(job.req["pages"])]
    else:
        groups = [[i] for i in range(total)]
    if len(groups) > 500:
        raise Stop(f"That would make {len(groups)} files. Split it into larger parts, such as pages=\"every 10\".")
    # A name with an ending is the pattern for the names, anything else is the folder for them.
    folder, stem = (job.out.parent, job.out.stem) if job.out.suffix.lower() == ".pdf" else (job.out, job.src.stem)
    width, names = len(str(total)), []
    for g in groups:
        tail = f"{g[0] + 1:0{width}}" + (f"-{g[-1] + 1:0{width}}" if len(g) > 1 else "")
        name, n = f"{stem}_{tail}.pdf", 2
        while name in names:
            name, n = f"{stem}_{tail}_{n}.pdf", n + 1
        names.append(name)
    old = [n for n in names if os.path.lexists(folder / n)]
    if old:
        raise Stop(f"{', '.join(old[:5])}{' and others are' if len(old) > 5 else ' is' if len(old) == 1 else ' are'} there already, and splitting replaces no file. Give another outputPath, such as a new folder.")
    made = [_bytes(_with_form(r, g)) for g in groups]
    for n, raw in zip(names, made):
        _save(folder / n, raw)
    left = sorted(set(range(total)) - {i for g in groups for i in g})
    return {"created": [str(folder / n) for n in names][:60], "files": len(names), "pagesOf": {n: _spans(g) for n, g in list(zip(names, groups))[:60]}, **({"pagesInNoFile": _spans(left)} if left else {})}


def _rotate(job):
    from pypdf import PdfWriter

    said = str(job.req.get("degrees") if job.req.get("degrees") not in (None, "") else "90").strip().lower().rstrip("°")
    word = {"right": 90, "clockwise": 90, "left": -90, "counterclockwise": -90, "upside down": 180, "around": 180}.get(said)
    try:
        turn = word if word is not None else int(float(said))
    except ValueError:
        raise Stop('degrees has to be 90, 180 or 270, clockwise. For a turn to the left use 270.') from None
    if turn % 90 or not turn % 360:
        raise Stop("degrees has to be 90, 180 or 270, clockwise. For a turn to the left use 270.")
    w = PdfWriter(clone_from=job.reader)
    pages = sorted(set(_pages(job.req.get("pages") or "all", len(w.pages))))
    for i in pages:
        w.pages[i].rotate(turn % 360)
    _save(job.out, _bytes(w))
    return {"created": str(job.out), "pages": len(w.pages), "turned": _spans(pages), "clockwise": turn % 360}


# ---- Forms ----
_KIND = {"/Tx": "text", "/Btn": "check box", "/Ch": "choice", "/Sig": "signature"}


def _widgets(reader):
    """Every field with its boxes: name, kind, value, choices and what is printed next to it."""
    out = {}
    for n, page in enumerate(reader.pages):
        for ref in page.get("/Annots") or []:
            a = ref.get_object()
            if a.get("/Subtype") != "/Widget":
                continue
            name, got = _field(a)
            flags = int(got.get("/Ff", 0) or 0)
            f = out.setdefault(".".join(name), {"page": n, "kind": _KIND.get(got.get("/FT"), "text"), "value": got.get("/V"), "near": "", "flags": flags, "max": got.get("/MaxLen"), "label": str(got.get("/TU") or ""), "boxes": [], "states": [], "choices": []})
            state = ""
            if got.get("/FT") == "/Btn":
                if flags & (1 << 16):
                    f["kind"] = "button"
                elif flags & (1 << 15):
                    f["kind"] = "one of"
                look = a.get("/AP")
                look = look.get_object().get("/N") if look is not None else None
                state = next((str(k) for k in (look.get_object().keys() if look is not None and hasattr(look.get_object(), "keys") else []) if k != "/Off"), "")
                if state and state not in f["states"]:
                    f["states"].append(state)
            f["boxes"].append((n, [float(x) for x in a["/Rect"]], state))
            if f["kind"] == "one of" and got.get("/Opt"):
                f["names"] = [str(o) for o in got["/Opt"]]
            elif f["kind"] == "choice" and got.get("/Opt") and not f["choices"]:
                f["choices"] = [(str(o[0]), str(o[1])) if isinstance(o, list) and len(o) > 1 else (str(o), str(o)) for o in got["/Opt"]]
    return {k: v for k, v in out.items() if v["kind"] != "button"}


def _printed(raw, fields):
    """Many forms call their fields "f1_01". What stands to the left of a box or right above it says what belongs in it."""
    import pypdfium2

    doc, had = pypdfium2.PdfDocument(raw), {}
    tidy = lambda s: re.sub(r"[\s_.…:]+$", "", re.sub(r"\s+", " ", s)).strip()
    order = lambda b: (min(b[0], b[2]), min(b[1], b[3]), max(b[0], b[2]), max(b[1], b[3]))
    every = [(n, order(b)) for f in fields.values() for n, b, _ in f["boxes"]]

    def words(n, *box):
        if n not in had:
            had[n] = doc[n].get_textpage()
        try:
            return tidy(had[n].get_text_bounded(*box))
        except Exception:
            return ""

    for f in fields.values():
        for k, (n, b, state) in enumerate(f["boxes"]):
            x0, y0, x1, y1 = order(b)
            # The words between this box and the next one on the same line.
            row = [o for m, o in every if m == n and o[1] < y1 and o[3] > y0]
            before = max([x0 - 220, 0, *(o[2] for o in row if o[2] <= x0)])
            after = min([x1 + 220, *(o[0] for o in row if o[0] >= x1)])
            right = words(n, x1, y0 - 1, after, y1 + 1) if f["kind"] in ("check box", "one of") else ""
            if f["kind"] == "one of" and right:
                f.setdefault("said", {})[state] = right[:60]
            if not k:
                f["near"] = (right[:60] if f["kind"] == "check box" else "") or words(n, before, y0, x0 + 1, max(y1 - 1, y0 + 6))[-60:] or words(n, x0 - 2, y1, x1, y1 + 14)[-60:]


def _shown(f):
    v = f["value"]
    if f["kind"] in ("check box", "one of"):
        return "" if v in (None, "/Off", "") else str(v).lstrip("/")
    if f["kind"] == "choice":
        shown = dict(f["choices"])
        v = [shown.get(str(x), x) for x in v] if isinstance(v, list) else shown.get(str(v), v)
    return "" if v is None else ", ".join(map(str, v)) if isinstance(v, list) else str(v)


def _offers(f):
    """The choices of a round button, in the words of the form where it has some."""
    names = f.get("names") or []
    return [f.get("said", {}).get(s) or (names[i] if i < len(names) else s.lstrip("/")) for i, s in enumerate(f["states"])]


def _told(name, f):
    row = {"field": name, "page": f["page"] + 1, "kind": f["kind"]}
    said = f["label"] or f["near"]
    if said and said.lower() != name.lower():
        row["label"] = said
    if _shown(f):
        row["now"] = _shown(f)[:80]
    if f["kind"] == "choice":
        row["choices"] = [c[1] for c in f["choices"]][:30]
    if f["kind"] == "one of":
        row["choices"] = _offers(f)[:30]
    if f["flags"] & 2:
        row["required"] = True
    return row


YES = {"yes", "true", "on", "x", "1", "checked", "ja", "check", "✓", "✔", "ticked"}
NO = {"no", "false", "off", "0", "", "unchecked", "nein", "none"}


def _fits(name, f, v):
    """The value as this field takes it."""
    text = "" if v is None else ("yes" if v else "no") if isinstance(v, bool) else str(int(v)) if isinstance(v, float) and v.is_integer() else str(v)
    low = text.strip().lower()
    if f["kind"] == "signature":
        raise Stop(f'"{name}" is a field for a digital signature, which only the person can give in a program for that. A picture of a signature goes in with change="add_picture".')
    if f["kind"] == "check box":
        if low in NO:
            return "/Off"
        on = f["states"][0] if f["states"] else "/Yes"
        if low in YES or low == on.lstrip("/").lower():
            return on
        raise Stop(f'"{name}" is a check box, so its value is yes or no and not "{text[:40]}".')
    if f["kind"] == "one of":
        if low in NO and low not in {s.lstrip("/").lower() for s in f["states"]}:
            return "/Off"
        for i, s in enumerate(f["states"]):
            if low in (s.lstrip("/").lower(), _offers(f)[i].lower()):
                return s
        raise Stop(f'"{name}" takes one of: {", ".join(_offers(f))}. "{text[:40]}" is none of them.')
    if f["kind"] == "choice" and f["choices"]:
        for real, shown in f["choices"]:
            if low in (real.lower(), shown.lower()):
                return real
        # Some lists also take words of one's own.
        if text and not f["flags"] & (1 << 18):
            raise Stop(f'"{name}" takes one of: {", ".join(c[1] for c in f["choices"][:30])}. "{text[:40]}" is none of them.')
    if f["max"] and len(text) > int(f["max"]):
        raise Stop(f'"{name}" takes {int(f["max"])} characters and "{text[:40]}" has {len(text)}.')
    return text


def _which(said, fields):
    """The field that is meant: by its name, by the end of its name or by the words next to it."""
    flat = lambda s: re.sub(r"[\W_]+", "", str(s).lower())
    if said in fields:
        return said
    for look in (lambda n, f: flat(n), lambda n, f: flat(n.split(".")[-1]), lambda n, f: flat(f["label"]), lambda n, f: flat(f["near"])):
        hit = [n for n, f in fields.items() if flat(said) and look(n, f) == flat(said)]
        if len(hit) == 1:
            return hit[0]
        if hit:
            raise Stop(f'"{said}" fits several fields: {", ".join(hit[:8])}. Use the exact name.')
    return ""


def _values(v):
    if isinstance(v, str) and v.strip():
        try:
            v = json.loads(v)
        except ValueError:
            raise Stop('values has to be a table of field and value, such as {"Name": "Anna Berg", "Agreed": "yes"}.') from None
    if isinstance(v, list):
        pairs = {}
        for x in v:
            if not isinstance(x, dict):
                raise Stop('values has to be a table of field and value, such as {"Name": "Anna Berg", "Agreed": "yes"}.')
            key = next((x[k] for k in ("field", "name", "key") if k in x), None)
            pairs.update({key: x.get("value")} if key is not None else x)
        v = pairs
    return v or {}


def _fill_form(job):
    from pypdf import PdfWriter
    from pypdf.generic import BooleanObject, NameObject

    r = job.reader
    form = r.trailer["/Root"].get("/AcroForm")
    fields = _widgets(r) if form is not None else {}
    if not fields:
        moving = form is not None and form.get_object().get("/XFA") is not None
        raise Stop(f"{job.src.name} {'is a form of an older kind (XFA) that only Adobe Reader can fill in' if moving else 'has no fields to fill in, it only looks like a form'}. Tell the person so. Nothing was written.")
    _printed(job.raw, fields)
    values = _values(job.req.get("values"))
    if not values:
        rows = [_told(n, f) for n, f in fields.items()]
        return {"fields": rows[:150], "count": len(rows), "note": "Nothing was written. To fill it in, send change=\"fill_form\" again with values and outputPath. Take values only from the request or a file, and leave out what is not known."}
    if not job.out:
        raise Stop('Give the new file as outputPath.')
    unknown, want = [], {}
    for said, v in values.items():
        name = _which(str(said), fields)
        if not name:
            unknown.append(str(said))
        else:
            want[name] = _fits(name, fields[name], v)
    if unknown:
        raise Stop(f'There is no field {", ".join(unknown[:8])}. The fields are: {"; ".join(n + (" (" + (f["label"] or f["near"]) + ")" if f["label"] or f["near"] else "") for n, f in list(fields.items())[:80])}. Nothing was written.')
    w = PdfWriter(clone_from=r)
    # A list can show other words than it holds: "Norway" for NO.
    typed = {n: dict(fields[n]["choices"]).get(v, v) for n, v in want.items() if fields[n]["kind"] not in ("check box", "one of")}
    for page in w.pages:
        if typed and page.get("/Annots") is not None:
            w.update_page_form_field_values(page, typed, auto_regenerate=False)
        _hold(page, {n: v for n, v in want.items() if typed.get(n) != v})
    top = w._root_object["/AcroForm"].get_object()
    # The second, hidden copy of such a form would still hold the old values, and Adobe Reader shows that one.
    if "/XFA" in top:
        del top["/XFA"]
    raw = _bytes(w)
    if not _seen(raw, list(typed.values())):
        top[NameObject("/NeedAppearances")] = BooleanObject(True)
        raw = _bytes(w)
    now = _widgets(_reader(raw, job.out.name))
    wrong = [n for n, v in want.items() if n not in now or str(now[n]["value"] if now[n]["value"] is not None else "") != v]
    if wrong:
        raise Stop(f'These fields did not take their value: {", ".join(wrong[:8])}. Nothing was written.')
    _save(job.out, raw)
    empty = [n for n, f in now.items() if not _shown(f) and f["kind"] != "signature"]
    must = [n for n in empty if now[n]["flags"] & 2]
    return {"created": str(job.out), "filled": {n: _shown(now[n]) for n in want}, **({"requiredButEmpty": must[:30]} if must else {}), **({"stillEmpty": [_told(n, now[n]).get("label") or n for n in empty][:40]} if empty else {})}


def _hold(page, want):
    """Lists hold a value of their own. Check boxes and round buttons, too, and each of their boxes shows whether it is the one."""
    from pypdf.generic import NameObject, TextStringObject

    for ref in page.get("/Annots") or []:
        a = ref.get_object()
        name, up, top = [], a, a
        for _ in range(32):
            if up.get("/T") is not None:
                name.insert(0, str(up["/T"]))
                top = top if len(name) > 1 else up
            if up.get("/Parent") is None:
                break
            up = up["/Parent"].get_object()
        v = want.get(".".join(name)) if a.get("/Subtype") == "/Widget" else None
        if v is None:
            continue
        if _field(a)[1].get("/FT") != "/Btn":
            top[NameObject("/V")] = TextStringObject(v)
            continue
        looks = a["/AP"]["/N"].get_object() if a.get("/AP") is not None and a["/AP"].get("/N") is not None else {}
        a[NameObject("/AS")] = NameObject(v if v in looks else "/Off")
        top[NameObject("/V")] = NameObject(v)


def _flat(page):
    """What stands in fields and in notes becomes a part of the page itself."""
    import pypdfium2.raw as raw

    raw.FPDFPage_Flatten(page, raw.FLAT_NORMALDISPLAY)


def _seen(raw, texts):
    """Whether the values also show on the page, and not only in the data behind it."""
    import pypdfium2

    texts = [t for t in texts if t.strip()]
    if not texts:
        return True
    doc = pypdfium2.PdfDocument(raw)
    try:
        doc.init_forms()
    except Exception:
        pass
    said = ""
    for i in range(len(doc)):
        _flat(doc[i])
        said += doc[i].get_textpage().get_text_range()
    flat = lambda s: re.sub(r"\s+", "", unicodedata.normalize("NFKC", s))
    said = flat(said)
    return all(flat(t) in said for t in texts)


# ---- A picture on a page, such as a signature ----
def _add_picture(job):
    from fpdf import FPDF
    from PIL import Image, ImageOps
    from pypdf import PdfReader, PdfWriter

    pic = Path(job.need("picture", "Give the path of the picture"))
    pic = pic if pic.is_absolute() else job.base / pic
    if not pic.is_file():
        raise Stop(f"Picture not found: {pic}.")
    try:
        im = ImageOps.exif_transpose(Image.open(pic))
        im = im.convert("RGBA" if "A" in im.getbands() or "transparency" in im.info else "RGB")
    except Exception:
        raise Stop(f"{pic.name} is no picture that can be opened here. Use PNG or JPG.") from None
    im.thumbnail((2400, 2400))
    w = PdfWriter(clone_from=job.reader)
    spot = str(job.req.get("near") or "").strip()
    pages = _pages(job.req.get("pages") or ("all" if spot else "last"), len(w.pages))
    places = _spots(job.raw, spot, pages) if spot else {}
    if spot and not places:
        raise Stop(f'"{spot}" stands on none of the pages that were looked at. Give the words as they stand in the PDF, or leave near out and name the page.')
    if spot and not job.req.get("pages"):
        pages = [max(places)]
    try:
        wide = float(job.req.get("widthCm") or 5) * 72 / 2.54
    except (TypeError, ValueError):
        raise Stop("widthCm has to be a number, such as 5.") from None
    done = []
    for i in sorted(set(pages)):
        if spot and i not in places:
            continue
        page = w.pages[i]
        if page.rotation:
            page.transfer_rotation_to_content()
        box = page.cropbox
        pw, ph = float(box.width), float(box.height)
        width = min(max(wide, 8), pw - 20)
        height = width * im.height / im.width
        if height > ph / 2:
            width, height = width * (ph / 2) / height, ph / 2
        if spot:
            x, y = _beside(places[i], width, height, pw, ph)
        else:
            x, y = pw - width - 50, 50
        x, y = min(max(x, 5), pw - width - 5), min(max(y, 5), ph - height - 5)
        sheet = FPDF(unit="pt", format=(pw, ph))
        sheet.set_auto_page_break(False)
        sheet.add_page()
        sheet.image(im, x, ph - y - height, width, height)
        top = PdfReader(io.BytesIO(bytes(sheet.output()))).pages[0]
        page.merge_translated_page(top, float(box.left), float(box.bottom), over=True, expand=False)
        done.append(i)
    _save(job.out, _bytes(w))
    return {"created": str(job.out), "pages": len(w.pages), "pictureOnPage": _spans(done), "place": f'next to "{spot}"' if spot else "bottom right", "note": "This is only a picture on the page and no digital signature. Its place was worked out, so the person should look at it."}


def _spots(raw, words, pages):
    """Where these words stand last on each page, as the page is seen: left, bottom, right, top, and the line for writing above, if there is one."""
    import pypdfium2

    doc, out = pypdfium2.PdfDocument(raw), {}
    for i in sorted(set(pages)):
        page = doc[i]
        chars = _chars(page)
        hits = _find(chars, words)[0]
        if not hits:
            continue
        see = _view(page)
        a, b = hits[-1]
        rects = [see(c[1]) for c in chars[a:b] if c[1]]
        if not rects:
            continue
        x0, y0, x1, y1 = min(r[0] for r in rects), min(r[1] for r in rects), max(r[2] for r in rects), max(r[3] for r in rects)
        # The box of an underscore is as high as a letter, and its line is at the bottom of it.
        lines = [(r[0], r[1], r[2], r[1] + 1) for r in (see(c[1]) for c in chars if c[1] and c[0] in "_….")] + [see(o.get_bounds()) for o in page.get_objects(max_depth=2) if o.type == 2]
        # A thin line or a row of underscores close above the words is where people sign.
        above = next((r[3] for r in lines if r[3] - r[1] < 6 and y1 - 4 <= r[1] <= y1 + 22 and r[0] < x1 and r[2] > x0), None)
        out[i] = (x0, y0, x1, y1, above)
    return out


def _beside(spot, width, height, pw, ph):
    x0, y0, x1, y1, above = spot
    if above is not None or x1 + 8 + width > pw - 10:
        return x0, (y1 if above is None else above) + 2
    return x1 + 8, y0 - 1


# ---- Smaller ----
def _shrink(job):
    from pypdf import PdfWriter

    try:
        most = float(job.req.get("maxMB") or 0) * 1e6
    except (TypeError, ValueError):
        raise Stop("maxMB has to be a number, such as 5.") from None
    before, best = len(job.raw), None
    if most and before <= most:
        raise Stop(f"{job.src.name} has {_mb(before)} and is already under {_mb(most)}, so there is nothing to do.")
    for dots, quality in ((150, 78), (120, 65), (96, 50), (72, 40)) if most else ((150, 75),):
        w = PdfWriter(clone_from=_reader(job.raw, job.src.name))
        n = _pictures(w, dots, quality)
        for p in w.pages:
            p.compress_content_streams()
        w.compress_identical_objects(remove_duplicates=True, remove_unreferenced=False)
        raw = _bytes(w)
        if best is None or len(raw) < len(best[0]):
            best = raw, dots, n
        if not most or len(raw) <= most:
            break
    raw, dots, n = best
    if len(raw) > before * 0.97:
        raise Stop(f"{job.src.name} has {_mb(before)} and cannot be made clearly smaller this way: {'its pictures are small already' if n else 'it holds no large pictures'}. Nothing was written.")
    _save(job.out, raw)
    return {"created": str(job.out), "before": _mb(before), "after": _mb(len(raw)), "pages": len(job.reader.pages), "picturesMadeSmaller": n, **({"finestPicture": f"{dots} dots per inch"} if n else {}), **({"note": f"{_mb(most)} could not be reached. This is the smallest that still can be read. Splitting it is the other way."} if most and len(raw) > most else {})}


def _mb(n):
    return f"{n / 1e6:.1f} MB" if n >= 1e6 else f"{max(1, round(n / 1000))} KB"


def _pictures(writer, dots, quality):
    """Photos and scans become as fine as a screen or a printer needs. Drawings, stencils and see-through pictures stay as they are."""
    from PIL import Image

    done, count = set(), 0
    for page in writer.pages:
        try:
            pictures = list(page.images)
        except Exception:
            continue
        inches = max(float(page.mediabox.width), float(page.mediabox.height)) / 72 or 11
        for x in pictures:
            ref = getattr(x, "indirect_reference", None)
            if ref is None or ref.idnum in done:
                continue
            done.add(ref.idnum)
            try:
                o, im = ref.get_object(), x.image
                if im is None or im.mode not in ("RGB", "L", "CMYK") or any(k in o for k in ("/SMask", "/Mask", "/ImageMask", "/Decode")):
                    continue
                old, side = len(o._data), max(im.size)
                small = min(1, dots * inches / side)
                if small < 0.95:
                    im = im.resize((max(1, round(im.width * small)), max(1, round(im.height * small))), Image.LANCZOS)
                trial = io.BytesIO()
                im.save(trial, "JPEG", quality=quality, optimize=True)
                if trial.tell() < old * 0.9:
                    x.replace(im, quality=quality, optimize=True)
                    count += 1
            except Exception:
                continue
    return count


# ---- Private text that has to go ----
def _chars(page):
    """Every character of a page with its place, in the order of reading."""
    import pypdfium2.raw as raw

    text = page.get_textpage()
    out = []
    for i in range(text.count_chars()):
        c = chr(raw.FPDFText_GetUnicode(text, i) or 32)
        try:
            box = text.get_charbox(i, loose=True)
        except Exception:
            box = None
        out.append((c, box if box and box[2] > box[0] and box[3] > box[1] else None))
    return out


# What stands for a word broken at the end of a line, and signs that nobody sees.
_NOTHING = "\x02\xad\ufffe\u200b\u200c\u200d\ufeff"


def _find(chars, words):
    """The places of these words, whatever the breaks between their letters, and longer words that only contain them."""
    flat, at = [], []
    for i, (c, _) in enumerate(chars):
        if c in _NOTHING:
            continue
        for x in unicodedata.normalize("NFKC", c).casefold():
            if not x.isspace():
                flat.append(x)
                at.append(i)
    said, want = "".join(flat), "".join(x for x in unicodedata.normalize("NFKC", words).casefold() if not x.isspace() and x not in _NOTHING)
    hits, inside, start = [], [], said.find(want) if want else -1
    while start >= 0:
        a, b = at[start], at[start + len(want) - 1] + 1
        joined = lambda i, edge: 0 <= i < len(chars) and chars[i][0].isalnum() and edge.isalnum()
        if joined(a - 1, want[0]) or joined(b, want[-1]):
            x, y = a, b
            while joined(x - 1, "a"):
                x -= 1
            while joined(y, "a"):
                y += 1
            inside.append("".join(c for c, _ in chars[x:y]))
        else:
            hits.append((a, b))
        start = said.find(want, start + 1)
    return hits, inside


def _view(page):
    """From the numbers of the page to what is seen: a page can be turned or cut."""
    x0, y0, x1, y1 = page.get_cropbox() or page.get_mediabox()
    turn = page.get_rotation() % 360

    def see(b):
        pts = [(b[0], b[1]), (b[2], b[3])]
        if turn == 90:
            pts = [(y - y0, x1 - x) for x, y in pts]
        elif turn == 180:
            pts = [(x1 - x, y1 - y) for x, y in pts]
        elif turn == 270:
            pts = [(y1 - y, x - x0) for x, y in pts]
        else:
            pts = [(x - x0, y - y0) for x, y in pts]
        return min(p[0] for p in pts), min(p[1] for p in pts), max(p[0] for p in pts), max(p[1] for p in pts)

    return see


def _wanted(req):
    v = req.get("texts") or req.get("text") or req.get("find") or req.get("words")
    if isinstance(v, str) and v.strip().startswith("["):
        try:
            v = json.loads(v)
        except ValueError:
            pass
    v = [str(x).strip() for x in (v if isinstance(v, (list, tuple)) else re.split(r"\s*[|;\n]\s*", str(v or ""))) if str(x).strip()]
    if not v:
        raise Stop('Say what has to go as texts, such as ["Anna Berg", "DE89 3704 0044 0532 0130 00"].')
    short = [x for x in v if len(re.sub(r"\W", "", x)) < 2]
    if short:
        raise Stop(f'"{short[0]}" is too short to look for. Give whole words or numbers.')
    return list(dict.fromkeys(v))


def _black_out(job):
    """A black box on top of a text hides nothing: the text can still be copied out. So each page with such a text becomes a picture
    with the boxes in it, everything that is not on a page is left out, and the finished file is searched once more."""
    import pypdfium2

    texts = _wanted(job.req)
    if job.out.resolve() == job.src.resolve():
        raise Stop("Give another outputPath, so that the original stays as it is.")
    doc = pypdfium2.PdfDocument(job.raw)
    try:
        # What was typed into a form and what stands in notes on a page becomes part of the page, where it is found, too.
        doc.init_forms()
    except Exception:
        pass
    boxes, seen, inside, bare, drawn = {}, {t: {} for t in texts}, {}, [], []
    for i in range(len(doc)):
        _flat(doc[i])
        page = doc[i]
        chars = _chars(page)
        if not any(not c.isspace() for c, _ in chars):
            bare.append(i)
        elif any(o.type == 3 for o in page.get_objects(max_depth=3)):
            drawn.append(i)
        for t in texts:
            hits, more = _find(chars, t)
            for m in more:
                inside.setdefault(m, i)
            if hits:
                seen[t][i] = len(hits)
                boxes.setdefault(i, []).extend(_rows([chars[k] for k in range(a, b)]) for a, b in hits)
    lost = [t for t in texts if not seen[t]]
    if not boxes:
        where = f" Page {_spans(bare)} {'is a picture' if len(bare) == 1 else 'are pictures'} without text, such as a scan, so it could not be searched." if bare else ""
        raise Stop(f'Nothing was written, because none of these stands in {job.src.name}: {", ".join(lost)}.{where} Tell the person that nothing was blacked out.')
    everything = False
    while True:
        raw = _bytes(_rebuilt(doc, boxes, range(len(doc)) if everything else boxes))
        left = _left(raw, texts)
        if not left:
            break
        if everything:
            raise Stop(f"{', '.join(left)} could not be taken out for certain, so nothing was written.")
        everything = True
    _save(job.out, raw)
    flat = range(len(doc)) if everything else sorted(boxes)
    note = "The words are gone from the new file and not only covered. The original still holds them."
    if lost or bare or drawn or inside:
        note += " Tell the person what is named here as not found or not searched, and that they should look through the file before they pass it on."
    return {
        "created": str(job.out), "pages": len(doc),
        "blackedOut": {t: f"{sum(p.values())} in all: " + ", ".join(f"{n} on page {i + 1}" for i, n in sorted(p.items())[:40]) + (" and more" if len(p) > 40 else "") for t, p in seen.items() if p},
        **({"notFound": lost} if lost else {}),
        **({"leftInLongerWords": [f"{w} (page {i + 1})" for w, i in list(inside.items())[:12]]} if inside else {}),
        **({"notSearchedBecauseScanned": _spans(bare)} if bare else {}),
        **({"wordsInPicturesNotSearched": _spans(drawn)} if drawn else {}),
        "pagesNowPictures": _spans(flat), "note": note + " On the pages that are pictures now, text can no longer be searched or copied.",
    }


def _rows(chars):
    """One box for each line that the words stand on."""
    rows = []
    for _, b in chars:
        if not b:
            continue
        r = rows[-1] if rows else None
        if r and min(r[3], b[3]) - max(r[1], b[1]) > 0.4 * min(r[3] - r[1], b[3] - b[1]) and -2 * (b[3] - b[1]) < b[0] - r[2] < 4 * (b[3] - b[1]):
            r[:] = [min(r[0], b[0]), min(r[1], b[1]), max(r[2], b[2]), max(r[3], b[3])]
        else:
            rows.append(list(b))
    return rows


def _rebuilt(doc, boxes, flat):
    """A new file with nothing in it but its pages. Those in flat are pictures."""
    import ctypes

    import pypdfium2
    import pypdfium2.raw as raw
    from PIL import ImageDraw
    from pypdf import PdfReader, PdfWriter

    new, flat = pypdfium2.PdfDocument.new(), set(flat)
    for i in range(len(doc)):
        if i not in flat:
            new.import_pages(doc, [i])
            continue
        page = doc[i]
        w, h = page.get_size()
        scale = min(200 / 72, (20e6 / (w * h)) ** 0.5)
        im = page.render(scale=scale, may_draw_forms=False).to_pil().convert("RGB")
        pen, x, y = ImageDraw.Draw(im), ctypes.c_int(), ctypes.c_int()
        for row in (r for hit in boxes.get(i, []) for r in hit):
            pts = []
            for px, py in ((row[0], row[1]), (row[2], row[3])):
                raw.FPDF_PageToDevice(page, 0, 0, im.width, im.height, 0, px, py, ctypes.byref(x), ctypes.byref(y))
                pts.append((x.value, y.value))
            # A little wider than the letters, so that nothing of them looks out.
            pen.rectangle([min(p[0] for p in pts) - 3, min(p[1] for p in pts) - 2, max(p[0] for p in pts) + 3, max(p[1] for p in pts) + 2], fill=(0, 0, 0))
        a, b, c = im.split()
        if a.tobytes() == b.tobytes() == c.tobytes():
            im = a
        jpg = io.BytesIO()
        im.save(jpg, "JPEG", quality=88, optimize=True)
        jpg.seek(0)
        sheet = new.new_page(w, h)
        pic = pypdfium2.PdfImage.new(new)
        pic.load_jpeg(jpg, inline=True)
        pic.set_matrix(pypdfium2.PdfMatrix().scale(w, h))
        sheet.insert_obj(pic)
        sheet.gen_content()
    got = io.BytesIO()
    new.save(got)
    out = PdfWriter()
    for p in PdfReader(got).pages:
        for k in ("/Annots", "/PieceInfo", "/Metadata", "/AA", "/B", "/StructParents", "/Thumb"):
            if k in p:
                del p[k]
        out.add_page(p)
    return out


def _left(raw, texts):
    """What still can be found in a finished file, on its pages and in the data behind them."""
    import pypdfium2
    from pypdf import PdfReader
    from pypdf.generic import ByteStringObject, StreamObject, TextStringObject

    doc, left = pypdfium2.PdfDocument(raw), set()
    pages = [_chars(doc[i]) for i in range(len(doc))]
    for t in texts:
        if any(_find(c, t)[0] for c in pages):
            left.add(t)
    r = PdfReader(io.BytesIO(raw))
    data = []

    def walk(o, deep=0):
        if isinstance(o, StreamObject) and o.get("/Subtype") != "/Image":
            try:
                data.append(o.get_data())
            except Exception:
                pass
        if isinstance(o, dict):
            for v in o.values():
                walk(v, deep + 1)
        elif isinstance(o, list):
            for v in o:
                walk(v, deep + 1)
        elif isinstance(o, TextStringObject):
            data.append(str(o).encode("utf-8", "ignore"))
        elif isinstance(o, ByteStringObject):
            data.append(bytes(o))

    for n in sorted({n for x in r.xref.values() for n in x} | set(r.xref_objStm)):
        try:
            walk(r.get_object(n))
        except Exception:
            continue
    low = [d.lower() for d in data]
    for t in texts:
        for form in {t, t.lower(), t.upper()}:
            for code in ("utf-8", "latin-1", "utf-16-be"):
                try:
                    b = form.encode(code).lower()
                except UnicodeEncodeError:
                    continue
                # "Berg" is no part of "Bergen" here either.
                edge = b"" if code == "utf-16-be" else rb"[0-9a-z\x80-\xff]"
                look = re.compile(rb"(?<!" + edge + rb")" + re.escape(b) + rb"(?!" + edge + rb")" if edge else re.escape(b))
                if len(b) >= 4 and any(look.search(d) for d in low):
                    left.add(t)
    return sorted(left)


# ---- The call ----
class Job:
    def __init__(self, req, base):
        self.req, self.base = req, Path(base)
        self.change = str(req.get("change") or "").strip().lower().replace("-", "_").replace(" ", "_")
        self.src = Path(self.need("file", "Give the PDF"))
        said = str(req.get("outputPath") or "").strip()
        self.out = Path(said) if said else None
        self.raw = _raw(self.src)
        self.reader = _reader(self.raw, self.src.name)

    def need(self, key, why):
        v = self.req.get(key)
        if v is None or not str(v).strip():
            raise Stop(f"{why} as {key}.")
        return v


DO = {"keep_pages": _keep_pages, "remove_pages": _keep_pages, "split": _split, "rotate": _rotate, "fill_form": _fill_form, "add_picture": _add_picture, "shrink": _shrink, "black_out": _black_out}


def change(req, base):
    try:
        job = Job(req, base)
        if job.change not in DO:
            raise Stop(f'change has to be one of: {", ".join(CHANGES)}. To put several files into one, use convert_doc.')
        if not job.out and job.change != "fill_form":
            raise Stop("Give the new file as outputPath.")
        if job.out and job.change != "split" and job.out.suffix.lower() != ".pdf":
            raise Stop("outputPath has to end in .pdf.")
        got = DO[job.change](job)
        if got.get("created") and _signed(job.reader):
            got["signature"] = "The original carries a digital signature. It does not count for the new file, so the original has to be kept."
        return got
    except Stop as e:
        said = str(e)
        return {"error": said if "othing was written" in said else said + " Nothing was written."}
