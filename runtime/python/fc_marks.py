"""Where a search of a script stops fitting its text, and marks that the text never had. An empty result does not say why."""
import ast
import itertools
import re
import sys

_CUTS, _FLAGS = {}, {}
# The app writes such lines between the parts of a document when it shows one. The file itself has none.
_SHOWN = re.compile(r"\\?\[(mail|page|slide|sheet|part|chapter|table)\b", re.I)
HINT = " A mark like [%s 1] stands only in the view that the read tool gives, not in the file. from read_any import parts; parts(path) gives the same text in pieces: [('%s 1', '...'), ...]"


def shown(pattern):
    m = _SHOWN.search(pattern)
    return HINT % (m[1].lower(), m[1].lower()) if m else ""


def _prefix(tree, count):
    from re import _compiler, _parser

    return _compiler.compile(_parser.SubPattern(tree.state, list(tree.data[:count])))


def _reach(tree, texts):
    """The longest beginning of the pattern that is found somewhere: (number of its parts, match, text)."""
    low, high, best = 0, len(tree.data) - 1, None
    while low < high:
        half = (low + high + 1) // 2
        hit = None
        try:
            find = _prefix(tree, half)
            hit = next(((m, t) for t in texts for m in [find.search(t)] if m), None)
        except Exception:
            pass
        if hit:
            low, best = half, (half, *hit)
        else:
            high = half - 1
    return best


def breaks(pattern, texts, flags=0):
    """What the pattern finds before it fails, and how the text goes on there."""
    from re import _constants as c
    from re import _parser

    some, room = [], 200_000
    # Line ends copied from the way a result was printed. No text that a script reads has them.
    if re.search(r"\\r|\r", pattern) and texts and not any("\r" in t for t in texts[:200]):
        return "The text holds no \\r. Its lines end with \\n alone, so write \\n where the pattern has \\r\\n"
    for t in dict.fromkeys(texts):
        some.append(t[:room])
        room -= len(some[-1])
        if room <= 0 or len(some) >= 60:
            break
    try:
        tree = _parser.parse(pattern, flags)
        trees = [tree]
        if len(tree.data) == 1 and tree.data[0][0] is c.BRANCH:
            trees = [_parser.SubPattern(tree.state, list(x.data)) for x in tree.data[0][1][1]]
        best = None
        for one in trees[:8]:
            got = _reach(one, some)
            if not got:
                continue
            count, m, text = got

            def letter(i):
                op, value = one.data[i]
                return op is c.LITERAL and chr(value).isalnum()

            # "of" and "out" begin alike. A word that fits by its first letter does not fit.
            if letter(count - 1) and letter(count):
                while count > 1 and letter(count - 1):
                    count -= 1
                m = _prefix(one, count).search(text)
                if not m:
                    continue
            # Only words of the pattern show that this is the right place.
            words = "".join(chr(v) if op is c.LITERAL else " " for op, v in one.data[:count])
            if not re.search(r"[^\W\d_]{3,}", words) and not any(op in (c.SUBPATTERN, c.BRANCH) and re.search(r"[^\W\d_]{3,}", m[0]) for op, _ in one.data[:count]):
                continue
            if not best or len(m[0]) > len(best[0][0]):
                best = (m, text, one, count)
        if not best:
            return ""
        m, text, one, count = best
        start = max(m.start(), m.end() - 70)
        # The rest of this line. A line that ends there has nothing that could be wrong.
        rest = text[m.end() : m.end() + 60].split("\n")[0].rstrip()
        if rest:
            said = f"It fits only as far as {text[start:m.end()]!r}, but the text there is {text[start:m.end() + 60].rstrip()!r}"
        else:
            said = f"It fits as far as {text[start:m.end()]!r}. The line ends there, but the pattern still wants something behind it: make that part optional or leave it out"
        # Several wordings in one pattern: each of them goes on in its own way.
        if any(op is c.BRANCH or (op is c.SUBPATTERN and any(x is c.BRANCH for x, _ in v[3])) for op, v in one.data[:count]):
            find, ways = _prefix(one, count), {}
            for t in some:
                for hit in itertools.islice(find.finditer(t), 200):
                    ways.setdefault(re.sub(r"\d+", "0", hit[0]), t[hit.start():hit.end() + 40].split("\n")[0].rstrip())
            more = [w for k, w in ways.items() if k != re.sub(r"\d+", "0", m[0])][:3]
            if more:
                said += ". Other places go on like this: " + ", ".join(map(repr, more)) + ". Write one pattern for each wording"
        return said
    except Exception:
        return ""


def _both(old, new):
    def run(frame):
        old(frame)
        new(frame)

    return run


def watched(source, more=None):
    """Looks at lines that cut a text at a fixed mark or search it with a compiled pattern: {line: function}."""
    out = dict(more or {})
    try:
        tree = ast.parse(source)
    except (SyntaxError, ValueError, RecursionError):
        return out
    for n in ast.walk(tree):
        if not (isinstance(n, ast.Call) and isinstance(n.func, ast.Attribute) and isinstance(n.func.value, ast.Name) and n.args):
            continue
        name, arg, look = n.func.value.id, n.args[0], None
        if n.func.attr in ("split", "partition", "rpartition") and isinstance(arg, ast.Constant) and isinstance(arg.value, str) and re.search(r"\w{3,}", arg.value):
            look = _cut(n.lineno, name, arg.value)
        elif n.func.attr in ("search", "match", "finditer", "findall") and isinstance(arg, ast.Name):
            look = _compiled(name, arg.id)
        if look:
            out[n.lineno] = _both(out[n.lineno], look) if n.lineno in out else look
    return out


def _of(frame, name):
    return frame.f_locals.get(name, frame.f_globals.get(name))


def _cut(line, name, mark):
    def look(frame):
        text = _of(frame, name)
        it = _CUTS.setdefault((line, mark), [0, False, ""])
        if it[1] or it[0] >= 200 or not isinstance(text, str) or not text.strip():
            return
        it[0] += 1
        it[1] = mark in text
        it[2] = it[2] or text[:4000]

    return look


def _compiled(name, arg):
    def look(frame):
        find, text = _of(frame, name), _of(frame, arg)
        if not isinstance(find, re.Pattern) or not isinstance(find.pattern, str) or not isinstance(text, str) or not text:
            return
        import fc_seen

        it = fc_seen._TRIED.setdefault(find.pattern, [0, False, []])
        _FLAGS[find.pattern] = find.flags & ~re.UNICODE
        it[0] += 1
        if it[1] or len(it[2]) >= 400:
            return
        if find.search(text[:200_000]):
            it[1] = True
        else:
            it[2].append(text[:200_000])

    return look


def report():
    out = []
    for (line, mark), (times, hit, text) in _CUTS.items():
        if times and not hit:
            begin = " ".join(text[:160].split())
            out.append(f"Line {line} cuts the text at {mark!r}, but that stands nowhere in it, so nothing was cut. The text begins with: {begin!r}." + shown(mark))
    return out[:2]


def first(found):
    """finditer that still gives every match, and tells whether there was one."""
    one = next(found, None)
    return (False, iter(())) if one is None else (True, itertools.chain([one], found))


def groups(error, line, scope):
    """'no such group' says nothing about how many there are."""
    if not isinstance(error, IndexError) or "no such group" not in str(error):
        return []
    for name in dict.fromkeys(re.findall(r"(?<![.\w])[A-Za-z_]\w*", line)):
        m = scope.get(name)
        if isinstance(m, re.Match):
            has = ", ".join(f"group({i + 1}) = {g!r}" for i, g in enumerate(m.groups()[:8])) or "none"
            return [f"  The pattern has {m.re.groups} group{'' if m.re.groups == 1 else 's'} in round brackets: {has}. (?:...) does not count as one. Use these numbers."]
    return []
