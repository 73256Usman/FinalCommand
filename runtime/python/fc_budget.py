"""A list of payments as a budget workbook, in one step: budget("bank_march.csv", "March_Budget.xlsx").

"Clean this bank export into a real monthly budget spreadsheet with totals" was the request that failed most often: rows were typed by hand
or left out, totals were typed as numbers, and costs were added to the income. Every row goes onto a sheet of its own here, the amounts are
numbers, the dates are dates, and each total is a formula over that sheet, so it follows when somebody changes or adds a row."""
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


def budget(source, out="Budget.xlsx", categories=None, currency=None, chart=False):
    """Makes the workbook and prints what is in it. categories={"Birch Studio": "Freelance"} sorts by a part of the text."""
    import openpyxl
    from openpyxl.styles import Font, PatternFill
    from openpyxl.utils import get_column_letter

    sources = [source] if isinstance(source, (str, os.PathLike)) else list(source)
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
    bold, white, blue = Font(bold=True), Font(bold=True, color="FFFFFF"), PatternFill("solid", start_color="1F4E78")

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
