"""A calculator page with sliders, made in one call.

Small models write such a page with a fault in it nearly every time: a slider that moves nothing, a table where every row shows the last month, a
number that is left out. Here the model gives the numbers and the formulas, and this file makes the page around them: a slider and a box for each
number, cards, a chart and a table. The formulas are worked out once before the page is written, so one that cannot be right is said at once."""
import ast
import json
import math
import re
from pathlib import Path

WORDS = {"min": "Math.min", "max": "Math.max", "abs": "Math.abs", "round": "round", "floor": "Math.floor", "ceil": "Math.ceil", "sqrt": "Math.sqrt", "log": "Math.log", "exp": "Math.exp", "pow": "Math.pow", "payment": "payment", "owed": "owed", "saved": "saved"}
OVER = {"first", "last", "total", "highest", "lowest"}
SHARE = re.compile(r"%|\b(?:pct|percent(?:age)?|rate|growth|margin|yield|interest|churn|inflation|discount|tip|apr|apy|roi|share|ratio|conversion)\b", re.I)
MONEY = re.compile(r"[$€£¥₹]|\b(?:cash|price|costs?|revenue|sales|mrr|arr|burn|income|salary|wages?|rent|payments?|balance|amount|profit|loss|loan|deposit|down payment|savings?|saved|budget|expenses?|spend(?:ing)?|fees?|value|debt|principal|mortgage|contributions?|bill|pays?|paid|owed|equity|capital|invest(?:ment|ed)|gross|net|wealth|money|usd|eur)\b", re.I)
COUNT = re.compile(r"\b(?:months?|years?|weeks?|days?|hours?|minutes?|people|persons?|customers?|users?|units?|number|count|guests?|seats?|quantity|qty|age|term|miles|km|kg|lbs?|litres?|liters?|gallons?|kwh|employees|staff|orders|visitors|times|factor|multiple)\b", re.I)


def _payment(loan, percent, years):
    """What a loan costs each month."""
    r, n = percent / 1200, years * 12
    return loan / n if not r else loan * r / (1 - (1 + r) ** -n)


def _owed(loan, percent, years, months):
    """What is still owed after so many months."""
    r, m = percent / 1200, min(months, years * 12)
    left = loan - _payment(loan, percent, years) * m if not r else loan * (1 + r) ** m - _payment(loan, percent, years) * ((1 + r) ** m - 1) / r
    return 0.0 if abs(left) < 0.005 else left


def _saved(start, each, percent, months):
    """What an amount has become after so many months, when something is added at the end of each."""
    r = percent / 1200
    return start + each * months if not r else start * (1 + r) ** months + each * ((1 + r) ** months - 1) / r


def _name(label):
    s = re.sub(r"\W+", "_", re.sub(r"%", " pct ", str(label)).lower()).strip("_")
    return "n" + s if s[:1].isdigit() else s


def _unit(label, value=None):
    s = re.sub(r"_", " ", str(label))
    if re.search(r"%|\b(?:pct|percent(?:age)?)\b", s, re.I):
        return "%"
    if re.search(r"\(\s*(?:in )?(?:months?|years?|weeks?|days?|hours?)\s*\)|\b(?:runway|break ?even|payback)\b", s, re.I) and not re.search(r"[$€£]", s):
        return ""
    if re.search(r"\b(?:hourly|daily|day|wage|tax) rate\b", s, re.I) and (value is None or abs(value) > 100):
        return "$"
    if SHARE.search(s) and not re.search(r"\b(?:tip|discount|interest|margin) (?:amount|paid|total)\b|\btotal (?:tip|discount|interest)\b", s, re.I) and (value is None or abs(value) <= 100):
        return "%"
    if MONEY.search(s) or re.search(r"\b(?:tip|discount|interest|tax)\b", s, re.I):
        return "$"
    return ""


def _nice(x, up=True):
    if x <= 0:
        return 1
    ten = 10 ** math.floor(math.log10(x))
    for m in (1, 2, 5, 10):
        if m * ten >= x * (1 - 1e-9):
            return m * ten
    return 10 * ten


def _short(x):
    x = round(float(x), 10)
    return int(x) if x == int(x) else x


def _fields(inputs):
    """Each number with a slider that can reach it: min, max and a step that the first value stands on."""
    if isinstance(inputs, dict):
        pairs = list(inputs.items())
    else:
        pairs = [(i.get("label") or i.get("name"), i) if isinstance(i, dict) else (i[0], i[1:] if len(i) > 2 else i[1]) for i in inputs]
    out = []
    for label, given in pairs:
        low = high = step = None
        if isinstance(given, dict):
            low, high, step = given.get("min"), given.get("max"), given.get("step")
            given = given.get("value", given.get("default", given.get("start")))
        elif isinstance(given, (list, tuple)):
            given, low, high, step = (list(given) + [None] * 4)[:4]
        if "…" in str(label) or given is None or "…" in str(given):
            raise ValueError('Write the real names and numbers in place of each "…": inputs={"Loan amount": 250000, "Interest rate (%)": 6.5, "Years": 30}.')
        if isinstance(given, str):
            given = float(re.sub(r"[^\d.\-]", "", given))
        value = _short(given)
        unit = _unit(label, value)
        if high is None or high <= value and value > 0:
            high = 100 if unit == "%" and value > 25 else _nice(abs(value) * 2.5) if value else 100
        if low is None or low > value:
            low = 0 if value >= 0 else -_nice(abs(value) * 2.5)
        want = _nice((high - low) / 200)
        if step is None or step <= 0:
            step = 1 if unit == "" and value == int(value) and want < 1 else want
        # A slider that cannot stand on the number moves it as soon as the page opens.
        while abs((value - low) / step - round((value - low) / step)) > 1e-6 and step > 1e-6:
            step = _nice(step / 2.5) if _nice(step / 2.5) < step else step / 10
        out.append({"id": _name(label), "label": re.sub(r"_", " ", str(label)).strip().capitalize() if "_" in str(label) else str(label).strip(), "value": value, "min": _short(low), "max": _short(high), "step": _short(step), "unit": unit})
    return out


class _Formula:
    """One formula, read once, that the page and this check both work with."""

    def __init__(self, where, text, inputs, columns, step, inside):
        self.where, self.text, self.inputs, self.columns, self.step, self.inside = where, str(text), inputs, columns, step, inside
        s = self.text.strip().lstrip("=").replace("^", "**").replace("×", "*").replace("÷", "/").replace("&&", " and ").replace("||", " or ")
        # "Cash on hand / Monthly burn": the names as the person reads them.
        for label, key in sorted([(l, k) for k, l in {**inputs, **columns}.items()], key=lambda p: -len(p[0])):
            if re.search(r"\W", label):
                s = re.sub(r"(?<![\w])" + re.escape(label) + r"(?![\w])", key, s, flags=re.I)
        try:
            self.tree = ast.parse(s, mode="eval").body
        except SyntaxError:
            raise ValueError(f'{where}: "{self.text}" is no formula that can be worked out. Use names, numbers, + - * / ** ( ), comparisons, "a if c else b" and min, max, round, sqrt, abs.') from None
        self.used = set()
        self.js = self._write(self.tree, inside)

    def _find(self, name):
        n = _name(name)
        both = {**self.inputs, **self.columns}
        if n in both or n in (_name(self.step), "step", "period"):
            return n
        near = [k for k in both if k.replace("_", "") == n.replace("_", "")] or [k for k in both if k.startswith(n + "_") or n.startswith(k + "_")] or [k for k in both if set(n.split("_")) <= set(k.split("_"))]
        if len(near) == 1:
            return near[0]
        raise ValueError(f'{self.where}: "{name}" in "{self.text}" is not known. The names are: {", ".join(both)}{", " + _name(self.step) if self.step else ""}.')

    def _write(self, n, row):
        w = lambda x: self._write(x, row)
        if isinstance(n, ast.Constant) and isinstance(n.value, (int, float)) and not isinstance(n.value, bool):
            return repr(n.value)
        if isinstance(n, ast.Constant) and isinstance(n.value, str):
            return w(ast.parse(n.value, mode="eval").body)
        if isinstance(n, ast.Name) and n.id.lower() == "never":
            return "Infinity"
        if isinstance(n, ast.Name):
            k = n.id = self._find(n.id)
            self.used.add(k)
            if k in self.columns and (row or k not in self.inputs):
                return f"s.{k}" if row else f"end.{k}"
            if k in self.inputs:
                return f"v.{k}"
            if not row:
                raise ValueError(f'{self.where}: "{k}" has no value outside of the table. Use last(...), first(...) or total(...).')
            return "n"
        if isinstance(n, ast.BinOp):
            op = {ast.Add: "+", ast.Sub: "-", ast.Mult: "*", ast.Div: "/", ast.Pow: "**", ast.Mod: "%"}.get(type(n.op))
            if op == "**":
                return f"Math.pow({w(n.left)}, {w(n.right)})"
            if op:
                rank = lambda x: 0 if isinstance(x, ast.IfExp) else 1 if isinstance(x, ast.BinOp) and isinstance(x.op, (ast.Add, ast.Sub)) else 2 if isinstance(x, ast.BinOp) and not isinstance(x.op, ast.Pow) else 0 if isinstance(x, (ast.Compare, ast.BoolOp)) else 3
                own = 1 if op in "+-" else 2
                a, b = w(n.left), w(n.right)
                return f"{a if rank(n.left) >= own else '(' + a + ')'} {op} {b if rank(n.right) > own or (op == '+' and rank(n.right) == own) else '(' + b + ')'}"
        if isinstance(n, ast.UnaryOp):
            return ("-" if isinstance(n.op, ast.USub) else "!" if isinstance(n.op, ast.Not) else "") + f"({w(n.operand)})" if not isinstance(n.operand, (ast.Constant, ast.Name)) else ("-" if isinstance(n.op, ast.USub) else "!" if isinstance(n.op, ast.Not) else "") + w(n.operand)
        if isinstance(n, ast.IfExp):
            return f"({w(n.test)} ? {w(n.body)} : {w(n.orelse)})"
        if isinstance(n, ast.BoolOp):
            return "(" + (" && " if isinstance(n.op, ast.And) else " || ").join(w(x) for x in n.values) + ")"
        if isinstance(n, ast.Compare) and len(n.ops) == 1:
            op = {ast.Lt: "<", ast.LtE: "<=", ast.Gt: ">", ast.GtE: ">=", ast.Eq: "===", ast.NotEq: "!=="}.get(type(n.ops[0]))
            if op:
                return f"{w(n.left)} {op} {w(n.comparators[0])}"
        if isinstance(n, ast.Call) and isinstance(n.func, (ast.Name, ast.Attribute)) and not n.keywords:
            f = (n.func.id if isinstance(n.func, ast.Name) else n.func.attr).lower()
            f = {"sum": "total", "final": "last", "end": "last", "maximum": "highest", "minimum": "lowest"}.get(f, f)
            if f in OVER and len(n.args) == 1:
                if row or not self.columns:
                    raise ValueError(f"{self.where}: {f}(...) looks at the whole table, so it belongs into results{'' if self.columns else ', and there is no table: give each={...}'}.")
                n.func = ast.Name(f)
                return f"{f}(run, (s, n) => {self._write(n.args[0], True)})"
            if f in ("payment", "owed", "saved") and len(n.args) != (3 if f == "payment" else 4):
                raise ValueError(f'{self.where}: write payment(loan, interest rate in percent, years), owed(loan, interest rate in percent, years, months paid) or saved(first amount, added each month, interest rate in percent, months).')
            if f in WORDS and n.args:
                n.func = ast.Name(f)
                return f"{WORDS[f]}({', '.join(w(a) for a in n.args)})"
        raise ValueError(f'{self.where}: "{self.text}" holds something that a formula cannot do here. Use names, numbers, + - * / ** ( ), comparisons, "a if c else b", min, max, round, sqrt, abs{"" if row else ", and over the table first(Cash < 0), last(Cash), total(Cash), highest(Cash), lowest(Cash)"}.')

    def work(self, v, s=None, n=0, run=None):
        """The value of the formula, worked out the same way as in the page."""
        go = lambda x: self.work_on(x, v, s, n, run)
        try:
            return float(go(self.tree))
        except (ZeroDivisionError, OverflowError, ValueError, TypeError):
            return math.nan

    def work_on(self, x, v, s, n, run):
        go = lambda y: self.work_on(y, v, s, n, run)
        if isinstance(x, ast.Constant):
            return x.value if not isinstance(x.value, str) else go(ast.parse(x.value, mode="eval").body)
        if isinstance(x, ast.Name) and x.id.lower() == "never":
            return math.inf
        if isinstance(x, ast.Name):
            k = self._find(x.id)
            if k in self.columns and (s is not None or k not in self.inputs):
                return (s if s is not None else run[-1])[k]
            return v[k] if k in self.inputs else n
        if isinstance(x, ast.BinOp):
            a, b = go(x.left), go(x.right)
            return {ast.Add: lambda: a + b, ast.Sub: lambda: a - b, ast.Mult: lambda: a * b, ast.Div: lambda: a / b, ast.Pow: lambda: a ** b, ast.Mod: lambda: math.fmod(a, b)}[type(x.op)]()
        if isinstance(x, ast.UnaryOp):
            return -go(x.operand) if isinstance(x.op, ast.USub) else (not go(x.operand)) if isinstance(x.op, ast.Not) else go(x.operand)
        if isinstance(x, ast.IfExp):
            return go(x.body) if go(x.test) else go(x.orelse)
        if isinstance(x, ast.BoolOp):
            return all(go(y) for y in x.values) if isinstance(x.op, ast.And) else any(go(y) for y in x.values)
        if isinstance(x, ast.Compare):
            a, b = go(x.left), go(x.comparators[0])
            return {ast.Lt: a < b, ast.LtE: a <= b, ast.Gt: a > b, ast.GtE: a >= b, ast.Eq: a == b, ast.NotEq: a != b}[type(x.ops[0])]
        f = x.func.id
        if f in OVER:
            at = lambda r, i: self.work_on(x.args[0], v, r, i, run)
            if f == "first":
                return next((i for i, r in enumerate(run[1:], 1) if at(r, i)), math.inf)
            if f == "last":
                return at(run[-1], len(run) - 1)
            every = [at(r, i) for i, r in enumerate(run) if i or f != "total"]
            return {"total": sum, "highest": max, "lowest": min}[f](every)
        a = [go(y) for y in x.args]
        if f == "round":
            d = 10 ** (int(a[1]) if len(a) > 1 else 0)
            return math.floor(a[0] * d + 0.5) / d
        return {"min": min, "max": max, "abs": abs, "floor": math.floor, "ceil": math.ceil, "sqrt": math.sqrt, "log": math.log, "exp": math.exp, "pow": pow, "payment": _payment, "owed": _owed, "saved": _saved}[f](*a)


def _shares(formulas, fields):
    """5.5 percent has to be divided by 100 somewhere. Without it a growth of 5.5 makes the amount six times as big each month."""
    seen = {}

    def walk(n, f):
        for x in ast.walk(n):
            if isinstance(x, ast.BinOp) and isinstance(x.op, (ast.Div, ast.Mult)) and isinstance(x.right, ast.Constant) and x.right.value in ((100, 1200, 36500, 5200, 400) if isinstance(x.op, ast.Div) else (0.01,)):
                for y in ast.walk(x.left):
                    if isinstance(y, ast.Name) and y.id.lower() != "never":
                        seen[f._find(y.id)] = True
            if isinstance(x, ast.Call) and isinstance(x.func, ast.Name) and x.func.id in ("payment", "owed", "saved"):
                for y in ast.walk(x.args[2 if x.func.id == "saved" else 1]):
                    if isinstance(y, ast.Name):
                        seen[f._find(y.id)] = True
    for f in formulas:
        walk(f.tree, f)
        # "margin / 100 * MRR" and "MRR * margin / 100" are both covered: the name stands left of the 100.
    for i in fields:
        if i["unit"] == "%" and any(i["id"] in f.used for f in formulas) and not seen.get(i["id"]):
            if abs(i["value"]) > 1:
                raise ValueError(f'"{i["label"]}" is {i["value"]} percent, so a formula needs {i["id"]} / 100, such as 1 + {i["id"]} / 100.')
            i["unit"] = "share"
            if i["max"] > 1 and i["value"]:
                i["max"], i["step"] = 1, min(i["step"], 0.01)


def calculator(out="calculator.html", title="", inputs=(), each=None, start=None, results=None, steps=12, step="Month", chart=None, currency="$", theme="light", note=""):
    """A page with a slider and a box for each number, cards, a chart and a table that all follow the sliders.

    inputs   {"Loan amount": 250000, "Interest rate (%)": 6.5}: every number a person can change, with its first value, or [value, min, max, step].
    each     {"Balance": "Balance * (1 + interest_rate_pct / 100 / 12) - payment"}: the columns of the table, worked out in this order for every step. The name of
             a column stands for its value so far. Leave it out where nothing goes on from month to month.
    start    {"Balance": "loan_amount"}: what a column begins with.
    results  {"Paid in total": "total(payment)", "Runs out in month": "first(Cash < 0)"}: the cards. A name of a column stands for its last value."""
    fields = _fields(inputs)
    if not fields:
        raise ValueError('Give the numbers that a person can change: inputs={"Loan amount": 250000, "Interest rate (%)": 6.5, "Years": 30}.')
    if len({f["id"] for f in fields}) < len(fields):
        raise ValueError("Two inputs have the same name.")
    # Several dicts in a list are one.
    one = lambda d: {k: x for part in d for k, x in part.items()} if isinstance(d, (list, tuple)) and all(isinstance(p, dict) for p in d) else d
    each, start, results = dict(one(each) or {}), dict(one(start) or {}), dict(one(results) or {})
    if not each and not results:
        raise ValueError('Say what the page works out: results={"Name": "formula"}, and each={"Column": "formula"} for a table month by month.')
    for k, x in list(each.items()) + list(results.items()):
        if "…" in f"{k}{x}":
            raise ValueError('Write a real name and formula in place of each "…".')
    ins, cols = {f["id"]: str(f["label"]) for f in fields}, {_name(k): str(k) for k in each}
    # "steps" can be one of the sliders, such as the years of a loan.
    long = None
    if isinstance(steps, str):
        long = _Formula("steps", steps, ins, {}, "", False)
    # All that is wrong with the formulas is said in one go. One fault at a time took a model as many tries as there were faults.
    wrong = []

    def formula(*given):
        try:
            return _Formula(*given)
        except ValueError as e:
            wrong.append(str(e))
    stray = [a for a in start if _name(a) not in cols]
    if stray:
        raise ValueError(f'start names "{stray[0]}", but each has no such column. The columns are: {", ".join(cols.values()) or "none"}.')
    rows = {k: formula(f'each "{l}"', each[l], ins, cols, step, True) for k, l in cols.items()}
    begin = {}
    for k, l in cols.items():
        given = next((x for a, x in start.items() if _name(a) == k), None)
        if given is None and k in ins:
            given = k
        if given is not None:
            begin[k] = formula(f'start "{l}"', given, ins, {}, "", False)
        elif rows[k] and k in rows[k].used:
            wrong.append(f'The column "{l}" goes on from its own last value, so say what it begins with: start={{"{l}": "{next(iter(ins))}"}} or another of {", ".join(ins)}.')
    cards = [(str(l), formula(f'results "{l}"', x, ins, cols, step, False)) for l, x in results.items()]
    if wrong:
        names = [m[1] for w in wrong if (m := re.search(r': "([^"]+)" in ".*" is not known', w))]
        raise ValueError((f'{", ".join(sorted(set(names)))}: no such name. The inputs are {", ".join(ins)}' + (f' and the columns {", ".join(cols)}' if cols else "") + ". Write each formula with these names only, or add a column for what is missing. " if len(set(names)) > 1 else "") + "\n".join(w if len(set(names)) < 2 else w.split(" is not known.")[0] + "." * (" is not known." in w) for w in wrong[:6]) + "\nNothing was written.")
    every = list(rows.values()) + list(begin.values()) + [f for _, f in cards] + ([long] if long else [])
    _shares(every, fields)

    def count(v):
        n = long.work(v) if long else float(steps)
        return max(1, min(600, int(round(n)))) if math.isfinite(n) else 1

    def walk(v, more=0):
        s = {k: begin[k].work(v) if k in begin else 0.0 for k in cols}
        table = [dict(s)]
        for n in range(1, max(count(v), more) + 1):
            for k in cols:
                s[k] = rows[k].work(v, s, n)
            table.append(dict(s))
        return table

    def all_of(v):
        run, far = (walk(v), walk(v, 1200) if any("first(" in f.js for _, f in cards) else None) if each else ([], None)
        return run, [f.work(v, None, 0, far if far and "first(" in f.js and "last(" not in f.js and "total(" not in f.js else run) for _, f in cards]

    first = {f["id"]: f["value"] for f in fields}
    run, values = all_of(first)
    for k, l in cols.items():
        if any(not math.isfinite(r[k]) for r in run):
            raise ValueError(f'The column "{l}" gives no number with the first values: {rows[k].text}. Is something divided by zero?')
    for (l, f), x in zip(cards, values):
        if math.isnan(x):
            raise ValueError(f'"{l}" gives no number with the first values: {f.text}. Is something divided by zero?')
    plain = lambda got: json.dumps([[[round(x, 9) if math.isfinite(x) else str(x) for x in r.values()] for r in got[0]], [round(x, 9) if math.isfinite(x) else str(x) for x in got[1]]])
    same, dead = plain((run, values)), []
    for f in fields:
        others = [f["value"] * 2 + (f["value"] == 0), f["value"] / 2, f["min"], f["max"], f["value"] + f["step"]]
        still = lambda base, was: all(plain(all_of({**base, f["id"]: x})) == was for x in others if x != f["value"])
        # With the first values a result can be "never" or be held at zero, and then nothing moves it until another slider has moved.
        if still(first, same) and all(still(b, plain(all_of(b))) for b in ({**first, g["id"]: x} for g in fields if g is not f for x in (g["min"], g["max"]))):
            dead.append(f["label"])
    if dead:
        raise ValueError(f'{", ".join(dead)}: moving {"this slider" if len(dead) == 1 else "these sliders"} changes no result. Use {"it" if len(dead) == 1 else "them"} in the formula that depends on {"it" if len(dead) == 1 else "them"}, or leave {"it" if len(dead) == 1 else "them"} out of inputs. Nothing was written.')
    if len(run) > 4:
        # Flat with the first values, and a result that a person would expect to move.
        flat = [l for k, l in cols.items() if k in begin and len({round(r[k], 6) for r in run}) == 1 and k in rows[k].used]
        if flat:
            raise ValueError(f'The column "{flat[0]}" stays the same in every row. Its formula has to say what is added or taken off each time.')

    # Dollars times a share are dollars, dollars divided by dollars are none. The formula knows that better than the name: "Interest in total" is no percent.
    power = {}

    def size(x, f):
        if isinstance(x, ast.Name) and x.id.lower() == "never":
            return 0
        if isinstance(x, ast.Name):
            k = f._find(x.id)
            if k in cols and (f.inside or k not in ins):
                return power.get(k, 0)
            return next((int(i["unit"] == "$") for i in fields if i["id"] == k), 0)
        if isinstance(x, ast.BinOp):
            p, q = size(x.left, f), size(x.right, f)
            return p + q if isinstance(x.op, ast.Mult) else p - q if isinstance(x.op, ast.Div) else p if isinstance(x.op, (ast.Pow, ast.Mod)) else max(p, q)
        if isinstance(x, ast.UnaryOp):
            return size(x.operand, f)
        if isinstance(x, ast.IfExp):
            return max(size(x.body, f), size(x.orelse, f))
        if isinstance(x, ast.Call):
            if x.func.id == "first":
                return 0
            if x.func.id in OVER:
                g = _Formula(f.where, "0", ins, cols, step, True)
                return size(x.args[0], g)
            return size(x.args[0], f) if x.func.id in ("payment", "owed", "saved", "round", "abs", "floor", "ceil") else max(size(y, f) for y in x.args)
        return 0
    for _ in range(3):
        for k in cols:
            power[k] = max(size(rows[k].tree, rows[k]), size(begin[k].tree, begin[k]) if k in begin else 0)

    def unit(l, f):
        if "first(" in f.js:
            return ""
        big, u = size(f.tree, f), _unit(l)
        paid = any(i["unit"] == "$" and i["id"] in f.used for i in fields) or any(power.get(k) for k in f.used)
        if big > 0 and "%" not in l:
            return "$"
        if u == "%":
            own = [i for i in fields if i["id"] in f.used]
            return "%" if re.search(r"\* 100\b|/ 0\.01", f.js) or len(f.used) == 1 and own and own[0]["unit"] == "%" else "share"
        return "$" if u == "$" and not paid and not COUNT.search(l) else ""

    heads = [{"id": k, "label": re.sub(r"_", " ", l), "unit": unit(l, rows[k]), "from": k in begin} for k, l in cols.items()]
    shown = chart if isinstance(chart, (list, tuple)) else [chart] if isinstance(chart, str) else [] if chart is False else [next(iter([h["label"] for h in heads if h["from"] and re.search(r"cash|balance|saving|value|wealth|total", h["label"], re.I)] or [h["label"] for h in heads if h["from"]] or [h["label"] for h in heads]), None)]
    lines = []
    for c in shown:
        k = _name(c) if c else ""
        if c and k not in cols:
            near = [x for x in cols if x in k or k in x]
            if len(near) != 1:
                raise ValueError(f'chart names "{c}", but the columns are: {", ".join(cols.values()) or "none"}.')
            k = near[0]
        if k and k not in lines:
            lines.append(k)
    # Dollars and percent on one scale say nothing.
    lines = [k for k in lines if next(h["unit"] for h in heads if h["id"] == k) == next(h["unit"] for h in heads if h["id"] == lines[0])][:4]
    name = title or re.sub(r"[_-]+", " ", Path(out).stem).strip().title()
    pick = lambda d: "{ " + ", ".join(f"{k}: {x}" for k, x in d.items()) + " }"
    code = [
        f"const INPUTS = [\n" + ",\n".join("  " + json.dumps(f, ensure_ascii=False) for f in fields) + "\n]",
        "// The columns of the table, and what they begin with.",
        f"const COLUMNS = {json.dumps(heads, ensure_ascii=False)}",
        f"const steps = (v) => {long.js if long else int(steps) if each else 0}",
        f"const begin = (v) => ({pick({k: begin[k].js if k in begin else '0' for k in cols}) if cols else '{}'})",
        f"// What happens in {step.lower()} n. A line that stands further down already uses the new values above it.",
        "function next(v, s, n) {\n" + "".join(f"  s.{k} = {f.js}\n" for k, f in rows.items()) + "}",
        "// The cards.",
        "const CARDS = [\n" + ",\n".join(f"  {{ label: {json.dumps(l, ensure_ascii=False)}, unit: {json.dumps(unit(l, f))}, far: {'true' if 'first(' in f.js and 'last(' not in f.js and 'total(' not in f.js else 'false'}, never: {'true' if 'first(' in f.js or 'Infinity' in f.js else 'false'}, of: (v, run, end) => {f.js} }}" for l, f in cards) + "\n]",
        f"const LINES = {json.dumps(lines)}, STEP = {json.dumps(step)}, SIGN = {json.dumps(currency)}",
    ]
    fields_html = "\n".join(
        f'      <div class="field"><label for="{f["id"]}">{_safe(f["label"])}</label><input type="number" id="{f["id"]}_box" aria-label="{_safe(f["label"])}" step="any" value="{f["value"]}"><input type="range" id="{f["id"]}" min="{f["min"]}" max="{f["max"]}" step="{f["step"]}" value="{f["value"]}"></div>'
        for f in fields)
    parts = {
        "@TITLE@": _safe(name), "@NOTE@": f'<p class="note">{_safe(note)}</p>' if note else "", "@THEME@": "dark" if str(theme).lower() == "dark" else "light", "@FIELDS@": fields_html,
        "@CARDS@": '<section class="cards" id="cards"></section>' if cards else "",
        "@CHART@": f'<section class="panel"><h2>{_safe(" and ".join(cols[k] for k in lines))} by {_safe(step.lower())}</h2><div class="legend" id="legend"></div><div class="plot"><canvas id="chart" role="img" aria-label="{_safe(" and ".join(cols[k] for k in lines))} by {_safe(step.lower())}"></canvas><div id="tip" hidden></div></div></section>' if lines else "",
        "@TABLE@": f'<section class="panel"><h2>{_safe(step)} by {_safe(step.lower())}</h2><div class="scroll"><table><thead><tr id="heads"></tr></thead><tbody id="rows"></tbody></table></div></section>' if cols else "",
        "@CODE@": "\n".join(code).replace("</", "<\\/"),
    }
    page = PAGE
    for k, x in parts.items():
        page = page.replace(k, x)
    path = Path(out)
    if path.suffix.lower() not in (".html", ".htm"):
        path = path.with_suffix(".html")
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(page, encoding="utf-8")

    def say(x, u):
        if math.isinf(x):
            return "never"
        return f"{x * 100:,.2f}%" if u == "share" else f"{x:,.2f}%" if u == "%" else f"{currency}{x:,.0f}".replace(currency + "-", "-" + currency) if u == "$" and (abs(x) >= 10000 or x == int(x)) else f"{currency}{x:,.2f}".replace(currency + "-", "-" + currency) if u == "$" else f"{x:,.2f}".rstrip("0").rstrip(".")
    print(f"{path.name} is ready: {len(fields)} slider{'s' * (len(fields) != 1)}, {len(cards)} card{'s' * (len(cards) != 1)}{', a chart' if lines else ''}{f' and a table of {len(run) - 1} rows' if cols else ''}. All of them follow the sliders.")
    print("With the first values it shows: " + "; ".join(f"{l}: {say(x, unit(l, f))}" for (l, f), x in zip(cards, values)))
    if cols:
        for r in sorted({1, 2, len(run) - 1} & set(range(1, len(run)))):
            print(f"{step} {r}: " + ", ".join(f"{h['label']} {say(run[r][h['id']], h['unit'])}" for h in heads))
    print("Check that these numbers make sense. If one does not, correct its formula and call it again. The page itself needs no other change.")
    return str(path)


def _safe(s):
    return str(s).replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace('"', "&quot;")


PAGE = r"""<!DOCTYPE html>
<html lang="en" data-theme="@THEME@">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>@TITLE@</title>
<style>
:root { --page: #f9f9f9; --card: #ffffff; --ink: #191919; --soft: #666666; --line: #e7e7e7; --base: #c2c2c2; --c1: #257de0; --c2: #f47230; --c3: #00b894; --c4: #f2a600; --bad: #c02f30; }
[data-theme="dark"] { --page: #0b0b0b; --card: #191919; --ink: #efefef; --soft: #9c9c9c; --line: #303030; --base: #474747; --c1: #338ced; --c2: #e76624; --c3: #00a888; --c4: #d28e05; --bad: #eb6263; color-scheme: dark; }
* { box-sizing: border-box; }
body { margin: 0; background: var(--page); color: var(--ink); font: 15px/1.5 system-ui, "Segoe UI", sans-serif; }
main { max-width: 1160px; margin: 0 auto; padding: 32px 20px 48px; display: grid; grid-template-columns: 320px minmax(0, 1fr); gap: 20px; align-items: start; }
header { grid-column: 1 / -1; }
h1 { margin: 0; font-size: 26px; line-height: 1.25; }
h2 { margin: 0 0 12px; font-size: 16px; }
.note { margin: 6px 0 0; color: var(--soft); }
.panel, .card { background: var(--card); border: 1px solid var(--line); border-radius: 12px; }
.panel { padding: 20px; margin-bottom: 20px; }
.field { display: grid; grid-template-columns: 1fr 116px; gap: 6px 12px; align-items: center; margin-bottom: 18px; }
.field input[type="range"] { grid-column: 1 / -1; width: 100%; accent-color: var(--c1); }
.field input[type="number"] { width: 100%; padding: 6px 8px; font: inherit; text-align: right; color: var(--ink); background: var(--page); border: 1px solid var(--base); border-radius: 8px; }
button { width: 100%; padding: 9px; font: inherit; color: var(--ink); background: transparent; border: 1px solid var(--base); border-radius: 8px; cursor: pointer; }
button:hover { background: var(--page); }
:focus-visible { outline: 2px solid var(--c1); outline-offset: 2px; }
.cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 12px; margin-bottom: 20px; }
.card { padding: 16px; }
.card span { display: block; color: var(--soft); font-size: 13px; }
.card b { font-size: 24px; line-height: 1.3; overflow-wrap: anywhere; }
.legend { display: flex; flex-wrap: wrap; gap: 4px 16px; color: var(--soft); font-size: 13px; }
.legend i { display: inline-block; width: 14px; height: 3px; margin-right: 6px; border-radius: 2px; vertical-align: middle; }
.plot { position: relative; height: 280px; }
.plot canvas { width: 100%; height: 100%; display: block; }
#tip { position: absolute; top: 0; padding: 6px 10px; font-size: 13px; pointer-events: none; white-space: nowrap; background: var(--card); border: 1px solid var(--base); border-radius: 8px; }
.scroll { overflow-x: auto; }
table { width: 100%; border-collapse: collapse; font-variant-numeric: tabular-nums; }
th, td { padding: 8px 10px; text-align: right; border-bottom: 1px solid var(--line); white-space: nowrap; }
th { color: var(--soft); font-size: 13px; font-weight: 600; }
th:first-child, td:first-child { text-align: left; }
.bad { color: var(--bad); }
@media (max-width: 860px) { main { grid-template-columns: minmax(0, 1fr); } }
</style>
</head>
<body>
<main>
  <header><h1>@TITLE@</h1>@NOTE@</header>
  <form class="panel" id="form">
    <h2>Your numbers</h2>
@FIELDS@
    <button type="button" id="reset">Back to the first values</button>
  </form>
  <div>
    @CARDS@
    @CHART@
    @TABLE@
  </div>
</main>
<script>
@CODE@

const el = (id) => document.getElementById(id)
const round = (x, d = 0) => Math.round(x * 10 ** d) / 10 ** d
const first = (run, is) => { const at = run.findIndex((s, n) => n > 0 && is(s, n)); return at < 0 ? Infinity : at }
const last = (run, of) => of(run[run.length - 1], run.length - 1)
const total = (run, of) => run.slice(1).reduce((sum, s, i) => sum + of(s, i + 1), 0)
const highest = (run, of) => Math.max(...run.map(of))
const lowest = (run, of) => Math.min(...run.map(of))
const payment = (loan, percent, years) => { const r = percent / 1200, n = years * 12; return r ? (loan * r) / (1 - (1 + r) ** -n) : loan / n }
const saved = (start, each, percent, months) => { const r = percent / 1200, up = (1 + r) ** months; return r ? start * up + (each * (up - 1)) / r : start + each * months }
const owed = (loan, percent, years, months) => { const r = percent / 1200, m = Math.min(months, years * 12), left = r ? loan * (1 + r) ** m - (payment(loan, percent, years) * ((1 + r) ** m - 1)) / r : loan - payment(loan, percent, years) * m; return Math.abs(left) < 0.005 ? 0 : left }
const digits = (x, d) => Math.abs(x).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d })
function show(x, unit, never) {
  if (x === Infinity && never) return 'Never'
  if (!Number.isFinite(x)) return 'No result'
  const minus = x < 0 && digits(x, 2) !== '0.00' ? '-' : ''
  if (unit === '$') return minus + SIGN + digits(x, Math.abs(x) >= 10000 || Number.isInteger(x) ? 0 : 2)
  if (unit === '%' || unit === 'share') return minus + (Math.abs(x) * (unit === 'share' ? 100 : 1)).toLocaleString('en-US', { maximumFractionDigits: 2 }) + '%'
  return minus + Math.abs(x).toLocaleString('en-US', { maximumFractionDigits: 2 })
}
const brief = (x, unit) => (Math.abs(x) >= 1000 ? (x < 0 ? '-' : '') + (unit === '$' ? SIGN : '') + new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(Math.abs(x)) : show(x, unit).replace(/\.00$/, ''))
function table(v, more = 0) {
  const s = begin(v), run = [{ ...s }], length = Math.max(1, Math.min(600, Math.round(steps(v)) || 1), more)
  for (let n = 1; n <= length; n++) { next(v, s, n); run.push({ ...s }) }
  return run
}
let run = []
function update() {
  const v = Object.fromEntries(INPUTS.map((i) => [i.id, Number(el(i.id + '_box').value) || 0]))
  run = COLUMNS.length ? table(v) : []
  const long = CARDS.some((c) => c.far) ? table(v, 1200) : run
  if (el('cards')) el('cards').innerHTML = CARDS.map((c) => { const x = c.of(v, c.far ? long : run, run[run.length - 1]); return `<div class="card"><span>${c.label}</span><b class="${x < 0 ? 'bad' : ''}">${show(x, c.unit, c.never)}</b></div>` }).join('')
  if (el('rows')) {
    el('heads').innerHTML = `<th>${STEP}</th>` + COLUMNS.map((c) => `<th>${c.label}</th>`).join('')
    el('rows').innerHTML = run.map((s, n) => `<tr><td>${n || 'Start'}</td>` + COLUMNS.map((c) => (n || c.from ? `<td class="${s[c.id] < 0 ? 'bad' : ''}">${show(s[c.id], c.unit)}</td>` : '<td>–</td>')).join('') + '</tr>').join('')
  }
  draw()
}
function draw(at = -1) {
  const canvas = el('chart')
  if (!canvas || !run.length) return
  const g = canvas.getContext('2d'), W = canvas.clientWidth || 640, H = canvas.clientHeight || 280, by = window.devicePixelRatio || 1, look = getComputedStyle(document.documentElement), color = (k) => look.getPropertyValue(k).trim() || '#257de0'
  canvas.width = W * by; canvas.height = H * by
  g.setTransform(by, 0, 0, by, 0, 0); g.clearRect(0, 0, W, H); g.font = '12px system-ui, sans-serif'
  const unit = COLUMNS.find((c) => c.id === LINES[0]).unit, all = run.flatMap((s) => LINES.map((k) => s[k])).filter(Number.isFinite), low = Math.min(0, ...all), high = Math.max(0, ...all), raw = (high - low || 1) / 4, ten = 10 ** Math.floor(Math.log10(raw)), gap = [1, 2, 5, 10].map((m) => m * ten).find((x) => x >= raw), bottom = Math.floor(low / gap) * gap, top = Math.ceil(high / gap) * gap || gap
  const left = 64, right = 12, up = 12, down = 26, X = (n) => left + ((W - left - right) * n) / (run.length - 1), Y = (x) => up + ((H - up - down) * (top - x)) / (top - bottom)
  g.lineWidth = 1; g.textAlign = 'right'; g.textBaseline = 'middle'
  for (let x = bottom; x <= top + gap / 2; x += gap) { g.strokeStyle = Math.abs(x) < gap / 2 ? color('--base') : color('--line'); g.beginPath(); g.moveTo(left, Y(x)); g.lineTo(W - right, Y(x)); g.stroke(); g.fillStyle = color('--soft'); g.fillText(brief(Math.abs(x) < gap / 2 ? 0 : x, unit), left - 8, Y(x)) }
  g.textAlign = 'center'; g.textBaseline = 'top'
  const every = Math.ceil((run.length - 1) / 12)
  for (let n = 0; n < run.length; n += every) g.fillText(String(n), X(n), H - down + 8)
  LINES.forEach((k, i) => {
    g.strokeStyle = color('--c' + (i + 1)); g.lineWidth = 2; g.lineJoin = 'round'; g.beginPath()
    run.forEach((s, n) => (n ? g.lineTo(X(n), Y(s[k])) : g.moveTo(X(n), Y(s[k])))); g.stroke()
    if (at >= 0) { g.fillStyle = color('--c' + (i + 1)); g.beginPath(); g.arc(X(at), Y(run[at][k]), 5, 0, Math.PI * 2); g.fill(); g.strokeStyle = color('--card'); g.stroke() }
  })
  if (LINES.length > 1) el('legend').innerHTML = LINES.map((k, i) => `<span><i style="background:var(--c${i + 1})"></i>${COLUMNS.find((c) => c.id === k).label}</span>`).join('')
  const tip = el('tip')
  tip.hidden = at < 0
  if (at >= 0) { tip.innerHTML = `<b>${at ? STEP + ' ' + at : 'Start'}</b><br>` + LINES.map((k) => { const c = COLUMNS.find((o) => o.id === k); return `${c.label}: ${show(run[at][k], c.unit)}` }).join('<br>'); if (X(at) > W / 2) { tip.style.left = 'auto'; tip.style.right = W - X(at) + 12 + 'px' } else { tip.style.right = 'auto'; tip.style.left = X(at) + 12 + 'px' } }
}
for (const i of INPUTS) {
  el(i.id).addEventListener('input', () => { el(i.id + '_box').value = el(i.id).value; update() })
  el(i.id + '_box').addEventListener('input', () => { el(i.id).value = el(i.id + '_box').value; update() })
}
el('form').addEventListener('submit', (e) => e.preventDefault())
el('reset').addEventListener('click', () => { for (const i of INPUTS) el(i.id).value = el(i.id + '_box').value = i.value; update() })
if (el('chart')) {
  el('chart').addEventListener('pointermove', (e) => { const r = el('chart').getBoundingClientRect(), n = Math.round(((e.clientX - r.left - 64) / (r.width - 76)) * (run.length - 1)); draw(Math.max(0, Math.min(run.length - 1, n))) })
  el('chart').addEventListener('pointerleave', () => draw())
  window.addEventListener('resize', () => draw())
}
update()
</script>
</body>
</html>
"""
