"""A list of payments as a budget workbook, in one step: budget("bank_march.csv", "March_Budget.xlsx").

"Clean this bank export into a real monthly budget spreadsheet with totals" was the request that failed most often: rows were typed by hand
or left out, totals were typed as numbers, and costs were added to the income. Every row goes onto a sheet of its own here, the amounts are
numbers, the dates are dates, and each total is a formula over that sheet, so it follows when somebody changes or adds a row.

plan() makes a budget to fill in from the names of its rows, and tracker() a list to write payments into."""
import csv
import datetime
import os
import re

DATE = re.compile(r"\bdate\b|datum|posted|posting|valuta|buchung|fecha|\bday\b|\btag\b", re.I)
SALDO = re.compile(r"balance|saldo|running|kontostand|remaining", re.I)
AMOUNT = re.compile(r"amount|betrag|importe|montant|umsatz|\bvalue\b|\bsum\b|\btotal\b|\bcost\b|\bprice\b|\bpaid\b|spent|kosten|wert|\busd\b|\beur\b|\bgbp\b", re.I)
OUT = re.compile(r"debit|withdraw|paid ?out|money ?out|\bout\b|\bsoll\b|ausgang|outflow|expense|ausgabe|belastung|charges?$", re.I)
IN = re.compile(r"credit|deposit|paid ?in|money ?in|\bin\b|\bhaben\b|eingang|inflow|income|einnahme|gutschrift", re.I)
SORT = re.compile(r"categor|kategorie|\bgroup\b|\bclass\b|rubrik", re.I)
TEXT = re.compile(r"desc|payee|merchant|memo|detail|\btext\b|\bname\b|zweck|supplier|vendor|\bitem\b|narrat|reference|\bwhat\b|empfänger|transaction", re.I)
CLOSED = re.compile(r"^(?:(?:grand |sub)?totals?|sums?|opening balance|closing balance|(?:starting|ending|final|beginning) balance|balance (?:brought|carried).*|summe|gesamt|endsaldo|anfangssaldo)\b", re.I)
# A state of the account is never a payment, also when a day stands beside it. "Total Wine" with a day is a shop.
STATE = re.compile(r"^(?:(?:opening|closing|starting|ending|final|beginning|previous|new|available|current) balance|balance (?:brought|carried|forward|b/?f|c/?f)\b.*|(?:anfangs|end|schluss|alter |neuer )?(?:saldo|kontostand)\b.*)\W*$", re.I)
EARNED = re.compile(r"payroll|salary|wages?\b|direct dep|paycheck|gehalt|lohn|freelance|dividend|income|pension|stipend|invoice paid|einnahme|bonus|commission", re.I)
BACK = re.compile(r"refund|return|cash ?back|reimburs|rückzahl|erstatt|rebate|reversal", re.I)
KINDS = [
    ("Eating out", r"restaurant|caf[eé]|coffee|starbucks|mcdonald|burger|pizza|doordash|grubhub|uber ?eats|deliveroo|lieferando|bistro|diner|bakery|bäcker|\bgrill\b|sushi|taco|kitchen|\bpub\b"),
    ("Insurance", r"insurance|versicherung|geico|allianz|state farm|progressive\b"),
    ("Housing", r"\brent\b|mortgage|landlord|miete|\bhoa\b|apartment|property|hypothek|housing"),
    ("Groceries", r"grocer|supermarket|super ?markt|whole foods|trader joe|\baldi\b|\blidl\b|edeka|\brewe\b|kroger|safeway|costco|walmart|tesco|sainsbury|publix|food (?:mart|market|lion)|\bmarket\b|lebensmittel"),
    ("Utilities", r"electric|\bpower\b|energy|\bwater\b|gas (?:bill|co|company|works)|utilit|\bstrom\b|stadtwerke|sewer|internet|comcast|xfinity|verizon|at&t|t-mobile|\bphone|mobile|telekom|vodafone|broadband|wasser|heizung"),
    ("Transport", r"\bshell\b|exxon|chevron|\bbp\b|\bgas\b|fuel|petrol|\buber\b|\blyft\b|taxi|parking|transit|\btrain|\brail|\bbahn\b|metro|\bbus\b|\btoll|tankstelle|car (?:repair|wash|service)|garage|mechanic"),
    ("Entertainment", r"netflix|spotify|hulu|disney|prime video|cinema|movie|theat|steam|youtube|icloud|\bgame|concert|kino|subscription|apple\.com|audible"),
    ("Health", r"dentist|doctor|pharmac|\bcvs\b|walgreens|clinic|hospital|medical|copay|\bgym\b|fitness|apotheke|\barzt|optic|health"),
    ("Travel", r"hotel|airbnb|flight|airline|airways|booking\.com|hostel"),
    ("Education", r"tuition|school|universit|course|udemy|kinderg|childcare|daycare|\bkita\b"),
    ("Savings and debt", r"savings|transfer to|\bloan|credit card|\bdebt|invest|sparen|kredit|brokerage"),
    ("Taxes and fees", r"\btax|\bfees?\b|service charge|interest|gebühr|overdraft|steuer|\birs\b"),
    ("Cash", r"\batm\b|withdrawal|\bcash\b|geldautomat|bargeld"),
    ("Shopping", r"amazon|\btarget\b|\bebay\b|\bikea\b|\bstore\b|\bshop|cloth|\bzara\b|h&m|best buy|\bmall\b|hardware|home depot|lowe'?s"),
]
MONTHS = "jan feb mar apr may jun jul aug sep oct nov dec".split()


def _rows(path):
    """Every row of the file as texts, whatever parts the columns."""
    if str(path).lower().endswith((".xlsx", ".xlsm")):
        import openpyxl

        ws = openpyxl.load_workbook(path, data_only=True).active
        return [["" if v is None else v for v in r] for r in ws.iter_rows(values_only=True)]
    with open(path, "rb") as f:
        data = f.read()
    for name in ("utf-8-sig", "utf-16" if data[:2] in (b"\xff\xfe", b"\xfe\xff") else "utf-8-sig", "cp1252", "latin-1"):
        try:
            text = data.decode(name)
            break
        except UnicodeDecodeError:
            continue
    best = []
    for mark in ",;\t|":
        got = [[c.strip() for c in r] for r in csv.reader(text.splitlines(), delimiter=mark, skipinitialspace=True)]
        wide = [len(r) for r in got if any(r)]
        width = max(set(wide), key=wide.count) if wide else 0
        if width > 1:
            best.append((wide.count(width) / len(wide), width, got))
    if not best:
        raise ValueError(f"{os.path.basename(str(path))} holds no table with columns.")
    return max(best, key=lambda b: (round(b[0], 1), b[1]))[2]


def number(value, comma=False):
    """"$1,204.00", "(45.10)", "1.250,00 €" and "12.30 DR" as a number, or None."""
    if isinstance(value, (int, float)) and not isinstance(value, bool):
        return float(value)
    s = str(value or "").strip().replace("\u2212", "-").replace("\xa0", " ")
    if not re.search(r"\d", s):
        return None
    minus = bool(re.match(r"^\(.*\)$", s) or re.search(r"\d\s*-$|\bDR\b\.?$", s, re.I) or re.match(r"^\W*-", s))
    s = re.sub(r"\b(?:USD|EUR|GBP|CAD|AUD|CHF|INR|DR|CR)\b\.?|[$€£¥₹()\s'+-]", "", s, flags=re.I)
    if not re.fullmatch(r"\d[\d.,]*|[.,]\d+", s):
        return None
    s = s.replace(".", "").replace(",", ".") if comma else s.replace(",", "")
    try:
        return -float(s) if minus else float(s)
    except ValueError:
        return None


def _comma(values):
    """Whether the comma is the decimal point in these amounts."""
    said = [re.sub(r"[^\d.,]", "", str(v)) for v in values if isinstance(v, str)]
    return any(re.search(r",\d{1,2}$", s) for s in said) and not any(re.search(r"\.\d{1,2}$", s) for s in said)


def _day(value, first):
    """A date, or None. first says whether the day stands before the month."""
    if isinstance(value, datetime.datetime):
        return value.date()
    if isinstance(value, datetime.date):
        return value
    s = str(value or "").strip()
    m = re.match(r"^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?!\d)", s)
    try:
        if m:
            return datetime.date(int(m[1]), int(m[2]), int(m[3]))
        m = re.match(r"^(\d{1,2})([-/.])(\d{1,2})[-/.](\d{4}|\d{2})(?!\d)", s)
        if m:
            a, b, y = int(m[1]), int(m[3]), int(m[4]) + (2000 if len(m[4]) == 2 else 0)
            return datetime.date(y, b, a) if first or m[2] == "." or a > 12 else datetime.date(y, a, b)
        m = re.match(r"^(?:(\d{1,2})[ -]([A-Za-z]{3})[a-z]*|([A-Za-z]{3})[a-z]* (\d{1,2})),?[ -](\d{4}|\d{2})$", s)
        if m and (m[2] or m[3]).lower() in MONTHS:
            return datetime.date(int(m[5]) + (2000 if len(m[5]) == 2 else 0), MONTHS.index((m[2] or m[3]).lower()) + 1, int(m[1] or m[4]))
    except ValueError:
        pass
    return None


def read(path):
    """The payments of a file: ([{date, text, category, amount}], what to tell, whether the comma is the decimal point). The amount is below zero where money went out."""
    rows, told = _rows(path), []
    # A bank writes its account and the period above the headings. The headings are the last line of words above the first payment.
    held = lambda r: [c for c in r if c not in ("", None)]
    days = [sum(_day(c, 0) is not None for c in r) for r in rows]
    sums = [sum(_day(c, 0) is None and number(c, _comma([c])) is not None for c in r) for r in rows]
    paid = [i for i, r in enumerate(rows) if sums[i] and len(held(r)) > 1 and (days[i] or not any(d and s for d, s in zip(days, sums)))]
    top = next((i for i in range(paid[0] - 1, -1, -1) if len(held(rows[i])) > 1 and not days[i] and not sums[i]), None) if paid else None
    if top is None:
        raise ValueError(f"{os.path.basename(str(path))} has no row with headings.")
    head = [str(c or "").strip() for c in rows[top]]
    body = [list(r) + [""] * (len(head) - len(r)) for r in rows[top + 1:] if any(c not in ("", None) for c in r)]
    col = lambda c: [r[c] for r in body]
    comma = _comma([v for c in range(len(head)) for v in col(c) if not _day(v, 0)])
    many = lambda c, test: sum(test(v) for v in col(c)) * 2 > sum(v not in ("", None) for v in col(c)) > 0
    is_day, is_sum = (lambda v: _day(v, 0) is not None), (lambda v: number(v, comma) is not None and _day(v, 0) is None)
    cols = range(len(head))
    date = next((c for c in cols if DATE.search(head[c]) and many(c, is_day)), next((c for c in cols if many(c, is_day)), None))
    sums = [c for c in cols if c != date and many(c, is_sum) and not SALDO.search(head[c])]
    gone, came = next((c for c in sums if OUT.search(head[c])), None), next((c for c in sums if IN.search(head[c])), None)
    pair = gone is not None and came is not None and gone != came
    amount = None if pair else next((c for c in sums if AMOUNT.search(head[c])), sums[-1] if sums else None)
    if not pair and amount is None:
        raise ValueError(f"{os.path.basename(str(path))} has no column with amounts. Its columns are {', '.join(head)}.")
    words = [c for c in cols if c not in (date, amount, *( [gone, came] if pair else [])) and not many(c, is_sum)]
    way = lambda v: bool(re.fullmatch(r"(?:debit|credit|dr|cr|in|out|income|expenses?|deposit|withdrawal|payment|soll|haben|einnahme|ausgabe)\.?", str(v).strip(), re.I))
    kind = next((c for c in words if all(way(v) for v in col(c) if v not in ("", None)) and any(col(c))), None)
    words = [c for c in words if c != kind]
    sort = next((c for c in words if SORT.search(head[c])), next((c for c in words if re.search(r"\btype\b|\bart\b", head[c], re.I)), None))
    text = next((c for c in words if c != sort and TEXT.search(head[c])), next((c for c in words if c != sort and any(re.search(r"[^\W\d_]", str(v)) for v in col(c))), None))
    slash = [re.match(r"^(\d{1,2})[-/](\d{1,2})[-/]", str(v)) for v in (col(date) if date is not None else [])]
    first = any(m and int(m[1]) > 12 for m in slash) or (comma and not any(m and int(m[2]) > 12 for m in slash))
    out, left = [], []
    for r in body:
        said = str(r[text] if text is not None else "").strip()
        if pair:
            a, b = number(r[came], comma), number(r[gone], comma)
            value = None if a is None and b is None else abs(a or 0) - abs(b or 0)
        else:
            value = number(r[amount], comma)
            if value is not None and kind is not None and r[kind] not in ("", None):
                value = abs(value) * (-1 if re.match(r"deb|dr|out|exp|with|pay|soll|aus", str(r[kind]).strip(), re.I) else 1)
        name = " ".join(str(r[sort] if sort is not None else "").split())
        day = _day(r[date], first) if date is not None else None
        if value is None or (day is None and any(CLOSED.search(str(c).strip()) for c in r if c not in ("", None))) or STATE.search(said):
            left.append(" ".join(str(c) for c in r if c not in ("", None))[:60])
            continue
        out.append({"date": day or (str(r[date]).strip() if date is not None else ""), "text": " ".join(said.split()), "category": name, "amount": round(value, 2)})
    if left:
        told.append(f"Left out, since they are no payments: {'; '.join(left[:5])}{f' and {len(left) - 5} more' if len(left) > 5 else ''}.")
    # Without a sign and without a word for it, a list of costs has costs only, unless a row says that it is income.
    if not pair and kind is None and out and (all(p["amount"] >= 0 for p in out) or all(p["amount"] <= 0 for p in out)):
        plus = [p for p in out if EARNED.search(p["category"] + " " + p["text"])]
        for p in out:
            p["amount"] = abs(p["amount"]) * (1 if p in plus else -1)
        if plus and len(plus) < len(out):
            told.append(f"The amounts have no sign. Taken as income by their words: {', '.join(dict.fromkeys(p['text'] or p['category'] for p in plus))}. All others count as costs.")
    return out, told, comma


def _sorted(payments, categories):
    """Gives every payment a category: the one of the caller, the one of the file, or one from its words."""
    wish = {str(k).lower(): str(v) for k, v in (categories or {}).items()}
    known, open_ = {}, {}
    for p in payments:
        low = p["text"].lower()
        said = next((v for k, v in wish.items() if k and k in low), "") or p["category"]
        if not said and p["amount"] > 0:
            said = "Refunds" if BACK.search(low) else "Salary" if re.search(r"payroll|salary|wage|direct dep|paycheck|gehalt|lohn", low) else "Other income"
        if not said:
            said = next((n for n, x in KINDS if re.search(x, low)), "")
        if not said:
            open_[p["text"] or "(no text)"] = open_.get(p["text"] or "(no text)", 0) + p["amount"]
            said = "Other"
        # "office" and "Office " are one category.
        p["category"] = known.setdefault(said.lower(), said if said != said.lower() else said[:1].upper() + said[1:])
    return open_


def _named(source):
    """The payments as text, bytes or an opened file instead of the name of a file: kept as a file of the app, so all goes on the same way."""
    if hasattr(source, "read"):
        source = source.read()
    if isinstance(source, str) and "\n" in source.strip():
        source = source.encode("utf-8")
    if not isinstance(source, (bytes, bytearray)):
        return source
    import atexit
    import shutil
    import tempfile

    folder = tempfile.mkdtemp(prefix="fc-budget-")
    atexit.register(shutil.rmtree, folder, True)
    path = os.path.join(folder, "payments.xlsx" if source[:4] == b"PK\x03\x04" else "payments.csv")
    with open(path, "wb") as f:
        f.write(source)
    return path


def budget(source, out="Budget.xlsx", categories=None, currency=None, chart=False):
    """Makes the workbook and prints what is in it. categories={"Birch Studio": "Freelance"} sorts by a part of the text."""
    import openpyxl
    from openpyxl.styles import Font, PatternFill
    from openpyxl.utils import get_column_letter

    sources = [_named(s) for s in ([source] if isinstance(source, (str, bytes, bytearray, os.PathLike)) or hasattr(source, "read") else source)]
    payments, told, raw, comma = [], [], "", False
    for s in sources:
        got, said, euro = read(s)
        comma = comma or euro
        payments += got
        told += said
        try:
            raw += open(s, "rb").read(200000).decode("utf-8", "ignore") if not str(s).lower().endswith("x") else ""
        except OSError:
            pass
    if not payments:
        raise ValueError(f"No payments were found in {', '.join(os.path.basename(str(s)) for s in sources)}.")
    other = _sorted(payments, categories)
    sign = currency or next((c for c in "€£¥₹$" if c in raw), next((s for n, s in (("EUR", "€"), ("GBP", "£")) if re.search(rf"(?<![a-z]){n}(?![a-z])", raw, re.I)), "€" if comma else "$"))
    sign = {"USD": "$", "EUR": "€", "GBP": "£"}.get(str(sign).upper(), sign)
    money, name = f'"{sign}"#,##0.00;[Red]-"{sign}"#,##0.00', {"$": "$", "€": "€", "£": "£"}.get(sign, sign)
    came = any(p["amount"] > 0 for p in payments)
    wb = openpyxl.Workbook()
    top, log = wb.active, wb.create_sheet("Transactions")
    top.title = "Summary"
    bold, white, blue = Font(name="Calibri", size=11, bold=True), Font(name="Calibri", size=11, bold=True, color="FFFFFF"), PatternFill("solid", start_color="1F4E78")

    def heading(ws, r):
        for c in ws[r]:
            if c.value not in (None, ""):
                c.font, c.fill = white, blue

    # A column that the file does not have is left out.
    keep = [h for h, k in (("Date", "date"), ("Description", "text"), ("Category", ""), ("Amount", "")) if not k or any(p[k] for p in payments)]
    log.append(keep)
    A, C, D = [f"Transactions!{x}:{x}" for x in (get_column_letter(keep.index(h) + 1) if h in keep else "A" for h in ("Date", "Category", "Amount"))]
    dated = [p for p in payments if isinstance(p["date"], datetime.date)]
    if len(dated) == len(payments):
        payments.sort(key=lambda p: p["date"])
    for p in payments:
        values = {"Date": p["date"], "Description": p["text"], "Category": p["category"], "Amount": p["amount"] if came else -p["amount"]}
        log.append([values[h] for h in keep])
        log.cell(log.max_row, len(keep)).number_format = money
        if keep[0] == "Date":
            log.cell(log.max_row, 1).number_format = "yyyy-mm-dd"
    heading(log, 1)
    log.freeze_panes, log.auto_filter.ref = "A2", f"A1:{get_column_letter(len(keep))}{log.max_row}"
    spent = {}
    for p in payments:
        if p["amount"] < 0 or not came:
            spent[p["category"]] = spent.get(p["category"], 0) + abs(p["amount"])
    spent = dict(sorted(spent.items(), key=lambda x: -x[1]))
    plus, minus = round(sum(p["amount"] for p in payments if p["amount"] > 0), 2), round(-sum(p["amount"] for p in payments if p["amount"] < 0), 2)
    if came:
        for r in (["Overview", "Amount"], ["Total Income", f'=SUMIF({D},">0")'], ["Total Expenses", f'=-SUMIF({D},"<0")'], ["Net", "=B2-B3"], []):
            top.append(r)
        heading(top, 1)
        start = 6
        top["A4"].font = top["B4"].font = bold
    else:
        start = 1
    for c, h in enumerate(["Category", "Actual", "Budget", "Left"], 1):
        top.cell(start, c, h)
    heading(top, start)
    for i, k in enumerate(spent, start + 1):
        top.cell(i, 1, k)
        top.cell(i, 2, f'=-SUMIFS({D},{C},A{i},{D},"<0")' if came else f"=SUMIF({C},A{i},{D})")
        top.cell(i, 4, f'=IF(C{i}="","",C{i}-B{i})')
    end = start + len(spent)
    if spent:
        for c, v in enumerate(["Total", f"=SUM(B{start + 1}:B{end})", f'=IF(COUNT(C{start + 1}:C{end})=0,"",SUM(C{start + 1}:C{end}))', f'=IF(COUNT(C{start + 1}:C{end})=0,"",SUM(D{start + 1}:D{end}))'], 1):
            top.cell(end + 1, c, v).font = bold
    months = sorted({(p["date"].year, p["date"].month) for p in dated})
    if len(months) > 1:
        ws = wb.create_sheet("Months", 1)
        ws.append(["Month", "Income", "Expenses", "Net"] if came else ["Month", "Total"])
        for i, (y, m) in enumerate(months, 2):
            when = f'{A},">="&A{i},{A},"<"&EDATE(A{i},1)'
            ws.append([datetime.date(y, m, 1)] + ([f'=SUMIFS({D},{D},">0",{when})', f'=-SUMIFS({D},{D},"<0",{when})', f"=B{i}-C{i}"] if came else [f"=SUMIFS({D},{when})"]))
            ws.cell(i, 1).number_format = "mmm yyyy"
        n = len(months) + 1
        ws.append(["Total"] + [f"=SUM({get_column_letter(c)}2:{get_column_letter(c)}{n})" for c in range(2, 5 if came else 3)])
        heading(ws, 1)
        for c in ws[n + 1]:
            c.font = bold
    for ws in wb.worksheets:
        for row in ws.iter_rows(min_row=2):
            for c in row:
                if c.number_format == "General" and (isinstance(c.value, (int, float)) or str(c.value or "").startswith("=") or (ws is top and c.column == 3)):
                    c.number_format = money
        for col in ws.columns:
            ws.column_dimensions[col[0].column_letter].width = min(48, max(14, max(len(str(c.value or "")) for c in col if not str(c.value or "").startswith("=")) + 3))
    drawn = ""
    if chart and spent:
        import fc_chart

        drawn = fc_chart.draw(wb, "Summary", chart if isinstance(chart, str) else "", "Category", ["Actual"], title="Spending by category" if came else "Total by category")
    wb.save(out)
    f = lambda v: f"{'-' if v < 0 else ''}{name}{abs(v):,.2f}"
    print(f"Made {os.path.basename(str(out))} with all {len(payments)} rows of {', '.join(os.path.basename(str(s)) for s in sources)} on the sheet Transactions, and live totals on the sheet Summary{' and by month on the sheet Months' if len(months) > 1 else ''}.")
    print(f"Total income {f(plus)}, total expenses {f(minus)}, net {f(round(plus - minus, 2))}." if came else f"Total {f(minus)}.")
    print(("Spent by category: " if came else "By category: ") + "; ".join(f"{k} {f(round(v, 2))}" for k, v in spent.items()) + ".")
    # Asked for the largest cost, a model took the one with the smallest number before a minus.
    paid = sorted((p for p in payments if p["amount"] < 0 or not came), key=lambda p: -abs(p["amount"]))
    if len(paid) > 1:
        print(f"Largest {'expense' if came else 'payment'}: {paid[0]['text'] or paid[0]['category']} {f(abs(paid[0]['amount']))}.")
    if drawn:
        print(f"Added {drawn}.")
    if other:
        print(f"The text says no category for: {'; '.join(f'{k} ({f(round(v, 2))})' for k, v in list(other.items())[:12])}. They are under Other. To sort them, call budget again with categories={{\"part of the text\": \"Category\"}}.")
    seen, twice = set(), []
    for p in payments:
        k = (p["date"], p["text"], p["amount"])
        if k in seen:
            twice.append(f"{p['date']} {p['text']} {f(p['amount'])}")
        seen.add(k)
    if twice:
        print(f"In the file twice with the same date, text and amount, and kept: {'; '.join(twice[:5])}. Ask the person if one is a mistake.")
    for t in told:
        print(t)
    return str(out)


def _items(part):
    """What a call names as rows: ["Rent", ("Food", 400)], {"Rent": 1950}, {"Housing": ["Rent", "Power"]} or {"Housing": {"Rent": 1950}} as (group, name, amount)."""
    out = []

    def one(group, x):
        if isinstance(x, dict) and ("name" in x or "item" in x):
            out.append((group, str(x.get("name", x.get("item"))), number(x.get("amount", x.get("planned")))))
        elif isinstance(x, dict):
            for k, v in x.items():
                many(str(k), v)
        elif isinstance(x, (list, tuple)) and len(x) == 2 and isinstance(x[1], (dict, list, tuple, set)):
            many(str(x[0]), x[1])
        elif isinstance(x, (list, tuple)) and x:
            out.append((group, str(x[0]), number(x[1]) if len(x) > 1 else None))
        elif x not in (None, ""):
            out.append((group, str(x), None))

    def many(name, v):
        if isinstance(v, (dict, set)) or (isinstance(v, (list, tuple)) and not (len(v) == 1 and number(v[0]) is not None)):
            for x in v.items() if isinstance(v, dict) and not any(isinstance(y, (dict, list, tuple, set)) for y in v.values()) else v:
                one(name, x)
        elif isinstance(v, str) and number(v) is None and re.search(r"[^\W\d_]", v):
            out.append((name, v, None))
        else:
            out.append(("", name, number(v[0] if isinstance(v, (list, tuple)) else v)))

    for x in part.items() if isinstance(part, dict) else ([part] if isinstance(part, str) else part or []):
        many(str(x[0]), x[1]) if isinstance(part, dict) else one("", x)
    # "Total Expenses" is made here, and never an entry. "Net salary" is one, and "…" is a name that nobody wrote.
    made = re.compile(r"^\W*(?:(?:(?:grand |sub)?totals?|sum)(?: (?:of )?(?:income|expenses?|costs?|revenue|spending))?|net(?: (?:income|savings|balance|total|profit|loss|result))?|\W*)\W*$", re.I)
    return [(g, " ".join(n.split()), a) for g, n, a in out if not made.match(n)]


def _sign(currency):
    s = str(currency or "$").strip()
    s = {"USD": "$", "EUR": "€", "GBP": "£", "JPY": "¥", "INR": "₹", "DOLLAR": "$", "DOLLARS": "$", "EURO": "€", "EUROS": "€"}.get(s.upper(), s)
    return f'"{s}"#,##0.00;[Red]-"{s}"#,##0.00' if len(s) == 1 else f'#,##0.00 "{s}";[Red]-#,##0.00 "{s}"'


def _look():
    from openpyxl.styles import Border, Font, PatternFill, Side

    fill, bold = lambda c: PatternFill("solid", start_color=c), lambda c="000000": Font(name="Calibri", size=11, bold=True, color=c)
    return {"head": (bold("FFFFFF"), fill("1F4E78")), "part": (bold("1F4E78"), fill("DDEBF7")), "total": (bold(), fill("F2F2F2")), "line": Border(top=Side(style="thin", color="7F7F7F"))}


def _paint(ws, row, wide, kind):
    look = _look()
    for c in range(1, wide + 1):
        ws.cell(row, c).font, ws.cell(row, c).fill = look[kind]
        if kind == "total":
            ws.cell(row, c).border = look["line"]


def _finish(ws, wide):
    from openpyxl.utils import get_column_letter
    from openpyxl.worksheet.properties import PageSetupProperties

    for c in range(1, wide + 1):
        texts = [str(ws.cell(r, c).value) for r in range(1, ws.max_row + 1) if ws.cell(r, c).value is not None and not str(ws.cell(r, c).value).startswith("=") and not ws.cell(r, c).font.italic]
        ws.column_dimensions[get_column_letter(c)].width = min(44, max(13, max(map(len, texts), default=0) + 3))
    from openpyxl.styles import Alignment

    for row in ws.iter_rows():
        for c in row:
            under = next((ws.cell(r, c.column) for r in range(c.row + 1, min(c.row + 6, ws.max_row + 1)) if '"' in ws.cell(r, c.column).number_format), None)
            if c.fill.start_color.rgb == "001F4E78" and under is not None:
                c.alignment = Alignment(horizontal="right")
            elif c.column == 1:
                c.alignment = Alignment(horizontal="left")
    ws.sheet_properties.pageSetUpPr = PageSetupProperties(fitToPage=True)
    ws.page_setup.orientation, ws.page_setup.fitToWidth, ws.page_setup.fitToHeight = "landscape", 1, 0


def plan(out="Budget.xlsx", income=(), costs=(), months=None, currency="$", total=None, chart=False, words=()):
    """A budget to plan with. It gets the names of the rows, and an amount where one is known: plan("Budget.xlsx", income=["Salary"],
    costs={"Housing": ["Rent", "Power"], "Food": ["Groceries"]}). Totals, net and layout are made here. months=12 gives a column for each month,
    total=20000 a sum that must not be passed, such as for a wedding, words=["Revenue", "Costs", "Profit"] other names for income, expenses and net."""
    import openpyxl
    from openpyxl.utils import get_column_letter as L

    earned, spent = _items(income), _items(costs)
    into, away, left = [str(w) for w in words][:3] if len(words) >= 3 else ("Income", "Expenses", "Net (income minus expenses)")
    if not spent and not earned:
        raise ValueError('Name the rows: plan("Budget.xlsx", income=["Salary"], costs={"Housing": ["Rent", "Power"], "Food": ["Groceries"]}).')
    names = [str(m) for m in months] if isinstance(months, (list, tuple)) else [m.capitalize() for m in MONTHS[: int(months) if months not in (True,) and 0 < int(months) <= 12 else 12]] if months else []
    grouped = any(g for g, _, _ in earned + spent)
    wb = openpyxl.Workbook()
    ws, money = wb.active, _sign(currency)
    ws.title = "Budget"
    head = (["Category"] if grouped else []) + ["Item"] + (names + ["Total"] if names else ["Planned", "Actual", "Difference"])
    at, wide = 3 if grouped else 2, len(head)
    ws.append(head)
    _paint(ws, 1, wide, "head")
    ends = {}

    def part(title, rows, sign):
        r = 2 if ws.max_row == 1 else ws.max_row + 2
        ws.cell(r, 1, title)
        _paint(ws, r, wide, "part")
        first = r + 1
        for r, (g, n, a) in enumerate(rows, first):
            if grouped:
                ws.cell(r, 1, g or title)
            ws.cell(r, at - 1, n)
            for c in range(at, at + (len(names) or 1)):
                ws.cell(r, c, a)
            if names:
                ws.cell(r, wide, f"=SUM({L(at)}{r}:{L(wide - 1)}{r})")
            else:
                ws.cell(r, wide, f'=IF({L(at + 1)}{r}="","",{L(at + 1)}{r}-{L(at)}{r})' if sign > 0 else f'=IF({L(at + 1)}{r}="","",{L(at)}{r}-{L(at + 1)}{r})')
        end = first + len(rows)
        ws.cell(end, 1, f"Total {title}")
        for c in range(at, wide + 1):
            ws.cell(end, c, f"=SUM({L(c)}{first}:{L(c)}{end - 1})")
        _paint(ws, end, wide, "total")
        ends[title] = (first, end)

    if earned:
        part(into, earned, 1)
    if spent:
        part(away, spent, -1)
    last = lambda: ws.max_row + 2
    if earned and spent:
        r = last()
        ws.cell(r, 1, left)
        for c in range(at, wide + 1):
            # The last column holds how far reality is from the plan. Both parts count what is better as above zero.
            ws.cell(r, c, f"={L(c)}{ends[into][1]}{'+' if not names and c == wide else '-'}{L(c)}{ends[away][1]}")
        _paint(ws, r, wide, "total")
    limit = number(total)
    if limit is not None or (spent and not earned and not names):
        r, e = last(), ends[away][1] if spent else ends[into][1]
        ws.cell(r, 1, "Whole budget")
        ws.cell(r, at, limit)
        ws.cell(r + 1, 1, "Left of the budget")
        spot = L(at)
        if names:
            ws.cell(r + 1, at, f'=IF({spot}{r}="","",{spot}{r}-{L(wide)}{e})')
        else:
            for c in (at, at + 1):
                ws.cell(r + 1, c, f'=IF(${spot}{r}="","",${spot}{r}-{L(c)}{e})')
        _paint(ws, r, wide, "part")
        _paint(ws, r + 1, wide, "total")
    for row in ws.iter_rows(min_row=2, min_col=at, max_col=wide):
        for c in row:
            c.number_format = money
    if not names:
        from openpyxl.styles import Font

        r = last()
        ws.cell(r, 1, "Difference above zero: more income or less spent than planned.").font = Font(name="Calibri", size=10, italic=True, color="7F7F7F")
    ws.freeze_panes = ws.cell(2, at)
    _finish(ws, wide)
    said, groups = [], list(dict.fromkeys(g for g, _, _ in spent if g))
    if len(groups) > 1 and len(groups) < len(spent):
        by, (first, end) = wb.create_sheet("By category"), ends[away]
        cols = [("Total", wide)] if names else [("Planned", at), ("Actual", at + 1)]
        by.append(["Category"] + [h for h, _ in cols])
        _paint(by, 1, len(cols) + 1, "head")
        for i, g in enumerate(dict.fromkeys(g or away for g, _, _ in spent), 2):
            by.cell(i, 1, g)
            for k, (_, c) in enumerate(cols, 2):
                by.cell(i, k, f"=SUMIF(Budget!$A${first}:$A${end - 1},$A{i},Budget!{L(c)}${first}:{L(c)}${end - 1})").number_format = money
        n = by.max_row
        by.append(["Total"] + [f"=SUM({L(k)}2:{L(k)}{n})" for k in range(2, len(cols) + 2)])
        for k in range(2, len(cols) + 2):
            by.cell(n + 1, k).number_format = money
        _paint(by, n + 1, len(cols) + 1, "total")
        _finish(by, len(cols) + 1)
        said.append(f"the {away.lower()} by category on the sheet By category")
    drawn = ""
    if chart:
        import fc_chart

        kind = chart if isinstance(chart, str) else ""
        if len(wb.sheetnames) > 1:
            drawn = fc_chart.draw(wb, "By category", kind, f"A2:A{n}", [f"B2:B{n}"] if names else [f"B2:B{n}", f"C2:C{n}"], title=f"{away} by category")
        elif spent:
            first, end = ends[away]
            drawn = fc_chart.draw(wb, "Budget", kind, f"{L(at - 1)}{first}:{L(at - 1)}{end - 1}", [f"{L(wide if names else at)}{first}:{L(wide if names else at)}{end - 1}"], title=away)
    wb.save(out)
    known = [a for _, _, a in earned + spent if a is not None]
    print(f"Made {os.path.basename(str(out))}: the sheet Budget with {f'{len(earned)} rows for {into.lower()} and ' if earned else ''}{len(spent)} for {away.lower()}, {'a column for ' + names[0] + ' to ' + names[-1] + ' and a total' if names else 'the columns Planned, Actual and Difference'}{', and ' + said[0] if said else ''}.")
    print("Live formulas: " + ", ".join([f"Total {t}" for t in ends] + ([left.split(" (")[0]] if len(ends) > 1 else []) + (["Left of the budget"] if limit is not None else [])) + ".")
    print("The amounts are empty, for the person to fill in." if not known else f"{len(known)} of {len(earned) + len(spent)} rows have an amount" + (", the others are empty for the person to fill in." if len(known) < len(earned) + len(spent) else "."))
    if drawn:
        print(f"Added {drawn}." + ("" if known else " It fills once there are amounts."))
    return str(out)


def tracker(out="Expense_Tracker.xlsx", categories=(), income=(), currency="$", year=None, chart=False):
    """A list to write payments into day by day, with live totals by category and month: tracker("Expenses.xlsx", categories=["Groceries", "Rent"], income=["Salary"])."""
    import openpyxl
    from openpyxl.worksheet.datavalidation import DataValidation

    spent, earned = [n for _, n, _ in _items(categories)], [n for _, n, _ in _items(income)]
    if not spent:
        raise ValueError('Name the categories: tracker("Expenses.xlsx", categories=["Groceries", "Rent", "Transport"], income=["Salary"]).')
    wb = openpyxl.Workbook()
    top, log, money, year, ROWS = wb.active, wb.create_sheet("Entries"), _sign(currency), int(year or datetime.date.today().year), 1000
    top.title = "Summary"
    head = ["Date", "Description", "Category"] + (["Income", "Expense"] if earned else ["Amount"])
    log.append(head)
    _paint(log, 1, len(head), "head")
    out_, in_ = ("E", "D") if earned else ("D", "")
    for r in range(2, ROWS + 1):
        log.cell(r, 1).number_format = "yyyy-mm-dd"
        for c in range(4, len(head) + 1):
            log.cell(r, c).number_format = money
    log.freeze_panes, log.auto_filter.ref = "A2", f"A1:{'E' if earned else 'D'}{ROWS}"
    whole = lambda x: f"Entries!${x}$2:${x}${ROWS}"
    if earned:
        for r in (["Overview", "Amount"], ["Total Income", f"=SUM({whole(in_)})"], ["Total Expenses", f"=SUM({whole(out_)})"], ["Net", "=B2-B3"]):
            top.append(r)
        _paint(top, 1, 2, "head")
        _paint(top, 4, 2, "total")
    spots = {}

    def table(title, names, x):
        start = top.max_row + 2 if top.cell(1, 1).value else 1
        top.cell(start, 1, title)
        top.cell(start, 2, "Amount")
        _paint(top, start, 2, "head")
        for i, n in enumerate(names, start + 1):
            top.cell(i, 1, n)
            top.cell(i, 2, f"=SUMIF({whole('C')},A{i},{whole(x)})")
        end = start + len(names) + 1
        top.cell(end, 1, "Total")
        top.cell(end, 2, f"=SUM(B{start + 1}:B{end - 1})")
        _paint(top, end, 2, "total")
        spots[title] = (start + 1, end - 1)

    table("Expenses by category", spent, out_)
    if len(earned) > 1:
        table("Income by category", earned, in_)
    list_ = DataValidation(type="list", formula1="=" + (f"Summary!$A${spots['Expenses by category'][0]}:$A${spots['Expenses by category'][1]}"), allow_blank=True, showErrorMessage=False)
    log.add_data_validation(list_)
    list_.add(f"C2:C{ROWS}")
    ws = wb.create_sheet("Months", 1)
    ws.append(["Month"] + (["Income", "Expenses", "Net"] if earned else ["Expenses"]))
    _paint(ws, 1, 4 if earned else 2, "head")
    for i in range(2, 14):
        when = f'{whole("A")},">="&A{i},{whole("A")},"<"&EDATE(A{i},1)'
        s = lambda x: f"=SUMIFS({whole(x)},{when})"
        ws.append([datetime.date(year, i - 1, 1)] + ([s(in_), s(out_), f"=B{i}-C{i}"] if earned else [s(out_)]))
        ws.cell(i, 1).number_format = "mmm yyyy"
    ws.append(["Total"] + [f"=SUM({x}2:{x}13)" for x in ("BCD" if earned else "B")])
    _paint(ws, 14, 4 if earned else 2, "total")
    for s in (top, ws):
        for row in s.iter_rows(min_row=2, min_col=2):
            for c in row:
                c.number_format = money
        _finish(s, 4 if s is ws and earned else 2)
    _finish(log, len(head))
    log.column_dimensions["B"].width, log.column_dimensions["C"].width = 34, 22
    drawn = ""
    if chart:
        import fc_chart

        a, b = spots["Expenses by category"]
        drawn = fc_chart.draw(wb, "Summary", chart if isinstance(chart, str) else "", f"A{a}:A{b}", [f"B{a}:B{b}"], title="Expenses by category")
    wb.save(out)
    print(f"Made {os.path.basename(str(out))}: the sheet Entries to write every payment into ({', '.join(head)}, with a list to choose the category from), the sheet Summary with live totals for {len(spent)} categories{', income, expenses and net' if earned else ''}, and the sheet Months for {year}.")
    print("It is empty, for the person to fill in." + (f" Added {drawn}. It fills once there are entries." if drawn else ""))
    return str(out)


def __getattr__(name):
    # "from fc_budget import style_sheet": the look of a workbook has a helper of its own.
    if not name.startswith("__"):
        import fc_look

        return getattr(fc_look, name)
    raise AttributeError(name)
