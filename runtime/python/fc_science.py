"""Portable science environment. Only explicit, bounded mathematical operations."""

import sys
import ast
import json
import re
import math
import csv
from decimal import Decimal, localcontext
from fractions import Fraction
from pathlib import Path

SCIENCE = Path(__file__).resolve().parent.parent / "science"
if str(SCIENCE) not in sys.path:
    sys.path.insert(0, str(SCIENCE))


class RequestError(Exception):
    pass


def need(ok, msg="Check the input values, units, and file layout."):
    if not ok:
        raise RequestError(msg)


def fmt(x):
    if isinstance(x, Fraction):
        if x.denominator == 1:
            return str(x.numerator)
        with localcontext() as ctx:
            ctx.prec = 14
            return f"{x} ≈ {Decimal(x.numerator) / Decimal(x.denominator):g}"
    return f"{float(x):.12g}"


def expression(text, variable=None):
    need(0 < len(text) <= 180 and re.fullmatch(r"[0-9x.+\s*/^()\-]+", text))
    text = re.sub(r"(?<=[\d)])x", "*x", text.strip().replace("^", "**"))
    tree = ast.parse(text, mode="eval")
    need(len(list(ast.walk(tree))) <= 92)

    def go(n):
        if isinstance(n, ast.Constant) and type(n.value) in (float, int):
            token = ast.get_source_segment(text, n)
            need(len(token) <= 24)
            return Fraction(token)
        if isinstance(n, ast.Name) and n.id == "x" and variable is not None:
            return variable
        if isinstance(n, ast.UnaryOp) and type(n.op) in (ast.UAdd, ast.USub):
            x = go(n.operand)
            return x if type(n.op) is ast.UAdd else -x
        need(isinstance(n, ast.BinOp))
        x, y = go(n.left), go(n.right)
        if type(n.op) is ast.Add:
            z = x + y
        elif type(n.op) is ast.Sub:
            z = x - y
        elif type(n.op) is ast.Mult:
            z = x * y
        elif type(n.op) is ast.Div:
            need(
                isinstance(y, Fraction) and y != 0,
                "Division requires a nonzero numeric denominator.",
            )
            z = x / y
        elif type(n.op) is ast.Pow:
            need(isinstance(y, Fraction) and y.denominator == 1 and (variable is None or 0 <= y <= 2))
            need(abs(y) <= 400, "Powers go up to 400 here. Use smaller values or run_python.")
            need(not (x == 0 and y <= 0))
            z = x ** int(y)
        else:
            raise ValueError
        if isinstance(z, Fraction):
            need(z.numerator.bit_length() < 512 and z.denominator.bit_length() < 512, "The exact result is too long here. Use run_python for this one.")
        elif variable is not None:
            need(z.count_ops() < 45 and len(str(z)) < 240)
        return z

    return go(tree.body)


def solve(expr):
    import sympy as sp

    x = sp.Symbol("x", real=True)
    left, right = expr.split("=")
    need(expr.count("^") + expr.count("**") <= 2)
    a, b = expression(left, x), expression(right, x)
    poly = sp.Poly(a - b, x)
    need(poly.degree() in (1, 2), "Use a linear or quadratic equation in x.")
    roots = sp.solve(poly.as_expr(), x)
    lines = [expr]
    for root in roots:
        need(
            sp.simplify(poly.as_expr().subs(x, root)) == 0,
            "A proposed root could not be verified.",
        )
        need(root.is_real is True)
        # Independent numeric substitution of the original sides.
        approx = Fraction(str(sp.N(root, 32)))
        v, w = expression(left, approx), expression(right, approx)
        need(math.isclose(float(v), float(w), rel_tol=1e-9, abs_tol=1e-9))
        lines.append(f"x = {root} · substitution verified")
    if not roots:
        lines.append("No real roots.")
    return lines


def units(r):
    import pint

    reg = pint.UnitRegistry(cache_folder=None)

    def unit(s):
        aliases = {
            "°F": "degF",
            "°C": "degC",
            "celsius": "degC",
            "fahrenheit": "degF",
            "kph": "km/h",
            "kmh": "km/h",
        }
        s = aliases.get(s, s)
        need(
            len(s) <= 25
            and re.fullmatch(
                r"[a-zA-Zµ]+(?:\^-?[1-4])?(?:[ /*][a-zA-Zµ]+(?:\^-?[1-4])?){0,3}", s
            )
        )
        return reg.parse_units(s)

    # Alone F and C are farad and coulomb. Beside each other or K they are temperatures.
    heat = {"f": "degF", "°f": "degF", "fahrenheit": "degF", "degf": "degF", "c": "degC", "°c": "degC", "celsius": "degC", "degc": "degC", "k": "kelvin", "kelvin": "kelvin"}
    both = [heat.get(r[k].strip().lower()) for k in ("src", "target")]
    try:
        a, b = map(unit, both if all(both) else (r["src"], r["target"]))
        q = reg.Quantity(float(r["value"]), a)
        z = q.to(b)
        need(
            math.isfinite(z.magnitude)
            and math.isclose(
                z.to(a).magnitude, q.magnitude, abs_tol=1e-9, rel_tol=1e-11
            )
        )
        return [
            f"{r['value']} {a} = {fmt(z.magnitude)} {b}",
            "Dimensions and reverse conversion verified.",
        ]
    except pint.DimensionalityError:
        raise RequestError("Incompatible dimensions. Check the requested units.")
    except pint.UndefinedUnitError:
        raise RequestError("Unknown unit. Check spelling and capitalization.")


def flows(r):
    import numpy_financial as nf

    values = [float(x) for x in r["values"]]
    need(2 <= len(values) <= 100 and all(math.isfinite(x) for x in values))
    words = ["Cash flows start at time zero. Each step is one equal period."]
    if r["kind"] == "npv":
        rate = float(r["rate"]) / 100
        need(-0.95 <= rate <= 10)
    else:
        signs = [v > 0 for v in values if v]
        need(
            sum(x != y for x, y in zip(signs, signs[1:])) == 1,
            "IRR requires one sign change here. Additional changes may produce multiple rates.",
        )
        rate = float(nf.irr(values))
        need(math.isfinite(rate) and rate > -1)
    a = float(nf.npv(rate, values))
    with localcontext() as ctx:
        ctx.prec = 45
        b = sum(
            Decimal(v) / (Decimal(1) + Decimal(str(rate))) ** i
            for i, v in enumerate(r["values"])
        )
    need(math.isfinite(a) and math.isclose(a, float(b), abs_tol=1e-6, rel_tol=1e-10))
    if r["kind"] == "irr":
        need(abs(a) < max(1e-7, sum(abs(v) for v in values) * 1e-9))
        words.insert(0, f"IRR · {100 * rate:.8g}% per period · residual NPV {a:.3g}")
    else:
        words.insert(0, f"NPV · {b:.2f} at {r['rate']}% per period")
    return words + [
        "Inputs · " + ", ".join(r["values"]),
        "Verified using an independent discounted sum.",
    ]


def sample(r):
    import numpy as np

    if r["name"] == "sample_stats":
        values = np.asarray(r["values"], dtype=float)
        need(len(values) >= 2 and np.all(np.isfinite(values)))
        return [
            f"n = {len(values)} · mean {fmt(values.mean())} · median {fmt(np.median(values))}",
            f"Sample standard deviation {fmt(values.std(ddof=1))}",
        ]
    mean, sd, n = float(r["mean"]), float(r["sd"]), r["count"]
    need(100 <= n <= 100000 and 0 <= sd <= 1e12 and abs(mean) <= 1e12)
    values = np.random.default_rng(2026).normal(mean, sd, n)
    p = np.percentile(values, [5, 50, 95])
    return [
        f"Normal distribution · mean {mean:g} · SD {sd:g} · {n:,} draws · seed 2026",
        f"p5 {fmt(p[0])} · p50 {fmt(p[1])} · p95 {fmt(p[2])}",
        f"Observed mean {fmt(values.mean())} · sample SD {fmt(values.std(ddof=1))}",
    ]


def money(x):
    x = str(x).strip()
    need(
        re.fullmatch(r"-?\d{1,15}(?:\.\d{1,2})?", x),
        "Amounts need at most two decimal places. Check missing values and thousands separators.",
    )
    return Decimal(x)


# Accounting programs name the same column in many ways. The first name is the one used here.
COLUMNS = {
    "entry": ("entry_id", "entry_no", "entry_number", "journal_entry", "journal_entry_id", "journal_id", "journal_no", "journal", "je", "je_id", "je_no", "je_number", "transaction_id", "voucher", "voucher_no"),
    "debit": ("debits", "debit_amount", "dr"),
    "credit": ("credits", "credit_amount", "cr"),
    "invoice": ("invoice_id", "invoice_no", "invoice_num", "invoice_number", "inv", "inv_id", "inv_no", "inv_number"),
    "vendor": ("vendor_name", "supplier", "supplier_name", "payee"),
    "amount": ("invoice_amount", "total", "total_amount", "gross_amount"),
    "currency": ("currency_code", "curr", "ccy"),
}


def finance_fields(names, expected):
    """The names of the columns as this check knows them. Two that could be meant leave it open."""
    fields = [re.sub(r"[^a-z0-9]+", "_", s.strip().lower()).strip("_") for s in names]
    need(len(fields) == len(set(fields)), "Two columns have the same name.")
    for want in expected - set(fields):
        found = [f for f in fields if f in COLUMNS[want] or re.sub(r"_[a-z]{3}$", "", f) == want and f[-3:].upper() in MONEY]
        if len(found) == 1:
            fields[fields.index(found[0])] = want
    return fields


# Behind the name of a column: "Amount_USD".
MONEY = {"USD", "EUR", "GBP", "CAD", "AUD", "CHF", "JPY", "INR", "PKR", "SEK", "NOK", "DKK", "PLN", "NZD", "ZAR", "SGD", "HKD", "CNY", "MXN", "BRL", "AED", "SAR"}


def finance_csv(p, name):
    from collections import defaultdict

    ledger = name == "check_ledger"
    expected = (
        {"entry", "debit", "credit", "currency"}
        if ledger
        else {"invoice", "vendor", "amount", "currency"}
    )
    totals = defaultdict(lambda: [Decimal(0), Decimal(0)])
    counts = defaultdict(list)
    with p.open(encoding="utf-8-sig", newline="") as f:
        raw = csv.reader(f, strict=True)
        names = next(raw)
        fields = finance_fields(names, expected)
        # Without a column for it, the whole file is in one currency.
        single = "currency" not in fields
        need(
            (expected - {"currency"}).issubset(fields),
            "Required columns: " + ", ".join(sorted(expected - {"currency"})) + ". This file has: " + ", ".join(s.strip() for s in names)[:300],
        )
        n = 0
        for row in raw:
            n += 1
            need(n <= 50000 and len(row) == len(fields))
            v = dict(zip(fields, (x.strip() for x in row)))
            curr = "" if single else v["currency"].upper()
            need(single or re.fullmatch("[A-Z]{3}", curr), "Each row needs a currency of three letters, such as USD.")
            if ledger:
                need(0 < len(v["entry"]) <= 128)
                de, cr = money(v["debit"] or "0"), money(v["credit"] or "0")
                need(
                    (de > 0 and cr == 0) or (de == 0 and cr > 0),
                    "Each posting needs exactly one positive debit or credit.",
                )
                key = (v["entry"], curr)
                totals[key][0] += de
                totals[key][1] += cr
            else:
                need(v["vendor"] and v["invoice"])
                key = (v["vendor"].casefold(), v["invoice"].casefold(), curr)
                money(v["amount"])
            counts[key].append(raw.line_num)
    need(n)
    if ledger:
        problems = [
            f"Line {counts[k][0]} · {k[0]} · {k[1] or 'one currency'} · debit less credit {a - b:+.2f}"
            for k, (a, b) in totals.items()
            if a != b
        ]
        return [
            f"{len(totals):,} journal groups · {n:,} postings · {len(problems):,} unbalanced",
            "Checked each entry within each currency. Up to 12 exceptions shown.",
        ] + problems[:12]
    problems = [", ".join(map(str, x[:12])) for x in counts.values() if len(x) > 1]
    return [
        f"{n:,} rows · {len(problems):,} repeated vendor, invoice and currency groups",
        "Review these row numbers before drawing conclusions.",
    ] + ["Rows " + s for s in problems[:12]]


def workbook(p):
    import zipfile
    from defusedxml import ElementTree as ET
    from openpyxl import load_workbook
    from openpyxl.utils import get_column_letter
    from openpyxl.utils.cell import range_boundaries

    # Inspect the package first. Do not open macros, remote links or formulas as code.
    with zipfile.ZipFile(p) as arc:
        files = arc.infolist()
        need(
            0 < len(files) <= 600 and len(set(i.filename for i in files)) == len(files)
        )
        need(sum(i.file_size for i in files) <= 24 * 1024 * 1024)
        count = 0
        for info in files:
            need(
                not re.search(
                    r"(?:vbaProject|externalLinks/|embeddings/|\.bin$)",
                    info.filename,
                    re.I,
                )
            )
            if info.filename.lower().endswith((".xml", ".rels")):
                doc = ET.fromstring(arc.read(info))
                if info.filename.startswith("xl/worksheets/"):
                    for c in doc.iter(
                        "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}c"
                    ):
                        count += 1
                        need(count <= 25000, "Use a workbook with up to 25,000 cells.")
    wb = load_workbook(p, read_only=False, data_only=False, keep_links=False)
    errors, unsupported, calculated = [], [], []
    try:
        for num, ws in enumerate(wb.worksheets, 1):
            need(ws.max_row * ws.max_column <= 100000 and num <= 32)
            active = set()
            memo = {}

            def resolve(addr):
                if addr in memo:
                    return memo[addr]
                if addr in active:
                    raise ArithmeticError("circular reference")
                if len(active) > 30:
                    raise ValueError
                active.add(addr)
                try:
                    cell = ws[addr]
                    if cell.data_type == "e":
                        raise ArithmeticError("error cell")
                    if type(cell.value) in (int, float):
                        z = Fraction(str(cell.value))
                    elif cell.data_type == "f" and isinstance(cell.value, str):
                        s = cell.value[1:].upper().replace("$", "")
                        if len(s) > 130:
                            raise ValueError
                        if re.search(r"#(?:REF!|DIV/0!|VALUE!|N/A|NUM!|NAME\?)", s):
                            raise ArithmeticError("broken formula")
                        if (
                            "^" in s
                            or "**" in s
                            or re.search(r"[^A-Z0-9.+*/(): \-]", s)
                        ):
                            raise ValueError

                        def sum_range(m):
                            a, b, c, d = range_boundaries(m[1])
                            if (c - a + 1) * (d - b + 1) > 500 or c < a or d < b:
                                raise ValueError
                            z = sum(
                                (
                                    resolve(get_column_letter(i) + str(j))
                                    for i in range(a, c + 1)
                                    for j in range(b, d + 1)
                                ),
                                Fraction(0),
                            )
                            return "(" + str(z) + ")"

                        s = re.sub(
                            r"SUM\(([A-Z]{1,3}\d+:[A-Z]{1,3}\d+)\)", sum_range, s
                        )
                        s = re.sub(
                            r"\b[A-Z]{1,3}[1-9]\d{0,6}\b",
                            lambda m: "(" + str(resolve(m[0])) + ")",
                            s,
                        )
                        z = expression(s)
                    else:
                        raise ValueError
                    memo[addr] = z
                    return z
                finally:
                    active.discard(addr)

            for row in ws.iter_rows():
                for cell in row:
                    if cell.data_type not in ("f", "e"):
                        continue
                    address = f"Sheet {num} · {cell.coordinate}"
                    try:
                        calculated.append(
                            address + " = " + fmt(resolve(cell.coordinate))
                        )
                    except RequestError as ex:
                        if str(ex).startswith("Division"):
                            errors.append(address + " · division by zero")
                        else:
                            unsupported.append(address)
                    except ArithmeticError as ex:
                        errors.append(address + " · " + str(ex))
                    except (
                        ValueError,
                        TypeError,
                        KeyError,
                        SyntaxError,
                        AttributeError,
                    ):
                        unsupported.append(address)
        return (
            [
                f"{len(wb.worksheets)} sheets · {len(calculated)} recalculated · {len(errors)} errors · {len(unsupported)} unverified",
                "Checked numeric arithmetic, same-sheet cells and simple SUM ranges. Other formulas require review. No workbook was rewritten.",
            ]
            + errors[:12]
            + [v + " · unverified" for v in unsupported[:8]]
            + calculated[:12]
        )
    finally:
        wb.close()


def model(p):
    from fc_records import unique
    import numpy as np

    s = json.loads(p.read_text(encoding="utf-8-sig"), object_pairs_hook=unique)
    kind = s["type"]
    if kind == "linear":
        from scipy.linalg import solve

        a, b = np.asarray(s["A"], dtype=float), np.asarray(s["b"], dtype=float)
        n = len(b)
        need(
            a.shape == (n, n)
            and b.shape == (n,)
            and 1 <= n <= 100
            and np.all(np.isfinite(a))
            and np.all(np.isfinite(b))
        )
        need(np.linalg.cond(a) < 1e10, "The system is singular or ill-conditioned.")
        x = solve(a, b)
        need(np.allclose(a @ x, b, rtol=1e-8, atol=1e-9))
        return [
            "Linear system · solution " + ", ".join(map(fmt, x)),
            f"Residual norm {fmt(np.linalg.norm(a @ x - b))}",
        ]
    if kind == "allocation":
        from scipy.optimize import linprog

        c, A, b = [
            np.asarray(s[k], dtype=float)
            for k in ("profit", "requirements", "available")
        ]
        need(1 <= len(c) <= 100 and 1 <= len(b) <= 200 and A.shape == (len(b), len(c)))
        need(all(np.all(np.isfinite(v)) and np.all(v >= 0) for v in (c, A, b)))
        sol = linprog(-c, A_ub=A, b_ub=b, method="highs")
        need(
            sol.success and np.all(A @ sol.x <= b + 1e-7) and np.all(sol.x >= -1e-7),
            "No bounded feasible allocation was verified.",
        )
        return [
            f"Maximum {fmt(-sol.fun)} · continuous allocation",
            ", ".join(map(fmt, sol.x)),
            "Verified against supplied capacity limits.",
        ]
    if kind == "schedule":
        from ortools.sat.python import cp_model

        duration = s["durations"]
        need(
            1 <= len(duration) <= 60
            and all(type(d) is int and 0 < d <= 10000 for d in duration)
        )
        horizon = sum(duration)
        tasks = cp_model.CpModel()
        starts = [
            tasks.new_int_var(0, horizon, "start" + str(i))
            for i in range(len(duration))
        ]
        ends = [starts[i] + v for i, v in enumerate(duration)]
        for a, b in s["before"]:
            need(0 <= a < len(duration) and 0 <= b < len(duration))
            tasks.add(ends[a] <= starts[b])
        finish = tasks.new_int_var(0, horizon, "finish")
        tasks.add_max_equality(finish, ends)
        tasks.minimize(finish)
        engine = cp_model.CpSolver()
        engine.parameters.num_search_workers = 1
        engine.parameters.max_time_in_seconds = 4.0
        code = engine.solve(tasks)
        need(
            code == cp_model.OPTIMAL,
            "Schedule is infeasible or was not solved within the time limit.",
        )
        values = [engine.value(k) for k in starts]
        need(all(values[a] + duration[a] <= values[b] for a, b in s["before"]))
        return [
            f"Minimum duration {engine.value(finish)} · precedence only · parallel tasks allowed",
            "Start times by index · " + ", ".join(map(str, values)),
        ]
    if kind == "decay":
        from scipy.integrate import solve_ivp

        initial, rate, duration = [float(s[k]) for k in ("initial", "rate", "duration")]
        need(
            0 < initial <= 1e12
            and 0 < duration <= 1e6
            and rate >= 0
            and rate * duration <= 100
        )
        z = solve_ivp(
            lambda t, y: -rate * y, (0, duration), [initial], rtol=1e-10, atol=1e-12
        )
        expected = initial * math.exp(-rate * duration)
        need(
            z.success and math.isclose(expected, z.y[0, -1], rel_tol=1e-7, abs_tol=1e-9)
        )
        return [
            f"Final value {fmt(expected)} · verified by numerical integration and exponential decay."
        ]
    if kind == "mesh":
        import trimesh

        dims = s["dimensions"]
        need(len(dims) == 3 and all(0 < d < 1e6 for d in dims))
        item = trimesh.creation.box(extents=dims)
        need(item.is_watertight and math.isclose(item.volume, math.prod(dims)))
        return [
            f"Box volume {fmt(item.volume)} · surface area {fmt(item.area)} · {len(item.faces)} triangles"
        ]
    raise RequestError(
        "Supported scenarios include linear, allocation, schedule, decay, and mesh."
    )


def execute(r):
    k = r["name"]
    if k == "calculate_exact":
        return [r["expr"] + " = " + fmt(expression(r["expr"]))]
    if k == "solve_equation":
        return solve(r["expr"])
    if k == "convert_units":
        return units(r)
    if k == "cashflows":
        return flows(r)
    if k in ("simulate_normal", "sample_stats"):
        return sample(r)
    if k == "check_balance":
        a, b, c = map(money, r["values"])
        return [
            ("Balanced" if a == b + c else "Out of balance")
            + f" · assets {a:.2f} · liabilities {b:.2f} · equity {c:.2f}",
            f"Difference {a - b - c:.2f}",
        ]
    p = Path(r["snapshot"])
    need(
        not p.is_absolute()
        and len(p.parts) == 2
        and p.parts[0] == "reviewed"
        and p.is_file()
        and not p.is_symlink()
    )
    if k == "check_workbook":
        return workbook(p)
    if k == "analyze_model":
        return model(p)
    if k in ("check_invoices", "check_ledger"):
        return finance_csv(p, k)
    raise ValueError


if __name__ == "__main__":
    try:
        request = json.loads(sys.stdin.buffer.read(12000))
        print(json.dumps({"lines": execute(request)}, ensure_ascii=True))
    except RequestError as err:
        print(json.dumps({"error": str(err)}))
    except Exception:
        print(
            json.dumps(
                {
                    "error": "Unable to verify this input. Check the expression or file format."
                }
            )
        )
