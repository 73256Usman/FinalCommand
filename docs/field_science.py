"""Builds the hard jobs for mathematics, physics, engineering and computer science and works out the truth.
Called by FieldScience.cjs: python field_science.py <kind> <seed> <folder>. Prints {"say": {page: rule}, "want": {...}}."""
import csv, gzip, json, math, os, random, sqlite3, subprocess, sys
from fractions import Fraction
import numpy as np
from scipy import integrate, optimize, stats

KIND, SEED, HOME = sys.argv[1], int(sys.argv[2]), sys.argv[3]
R, N = random.Random(SEED * 31 + len(KIND)), np.random.default_rng(SEED * 31 + len(KIND))
SRC = os.path.join(HOME, {"math": "problems", "physics": "lab", "engineering": "input", "code": "input"}[KIND])
os.makedirs(SRC, exist_ok=True)
say, want = {}, {}


def put(name, text):
    p = os.path.join(SRC, name)
    os.makedirs(os.path.dirname(p), exist_ok=True)
    with open(p, "w", encoding="utf-8", newline="\n") as f:
        f.write(text)


def table(name, head, rows):
    put(name, "\n".join([",".join(head)] + [",".join("" if v is None else str(v) for v in r) for r in rows]) + "\n")


def book(name, title, rows):
    import openpyxl
    w = openpyxl.Workbook()
    w.active.title = title
    for r in rows:
        w.active.append(r)
    w.save(os.path.join(SRC, name))


def dumps(x):
    return json.dumps(x, indent=1)


def math_job():
    # 1 exact linear system
    n = 9
    while True:
        A = [[R.randint(-9, 9) for _ in range(n)] for _ in range(n)]
        if abs(np.linalg.det(np.array(A, float))) > 1:
            break
    b = [R.randint(-30, 30) for _ in range(n)]
    M = [[Fraction(v) for v in A[i]] + [Fraction(b[i])] for i in range(n)]
    for i in range(n):
        k = next(j for j in range(i, n) if M[j][i])
        M[i], M[k] = M[k], M[i]
        M[i] = [v / M[i][i] for v in M[i]]
        for j in range(n):
            if j != i:
                M[j] = [x - M[j][i] * y for x, y in zip(M[j], M[i])]
    want["system"] = [str(M[i][n]) for i in range(n)]
    put("system.txt", "\n".join(" ".join(map(str, A[i])) + " | " + str(b[i]) for i in range(n)) + "\n")
    # 2 plan with minimum lots, whole units
    P, K = 12, 5
    use = [[R.randint(1, 9) for _ in range(K)] for _ in range(P)]
    gain = [sum(u) * R.randint(3, 6) + R.randint(0, 25) for u in use]
    cap = [R.randint(420, 700) for _ in range(K)]
    lot, top = [R.randint(12, 30) for _ in range(P)], [R.randint(45, 80) for _ in range(P)]
    c = np.r_[-np.array(gain, float), np.zeros(P)]
    rows = [np.r_[[use[p][k] for p in range(P)], np.zeros(P)] for k in range(K)]
    lo, hi = [-np.inf] * K, list(cap)
    for p in range(P):
        a = np.zeros(2 * P); a[p], a[P + p] = 1, -top[p]; rows.append(a); lo.append(-np.inf); hi.append(0)
        a = np.zeros(2 * P); a[p], a[P + p] = 1, -lot[p]; rows.append(a); lo.append(0); hi.append(np.inf)
    s = optimize.milp(c, constraints=optimize.LinearConstraint(np.array(rows), lo, hi), integrality=np.ones(2 * P), bounds=optimize.Bounds(0, np.r_[top, np.ones(P)]), options={"mip_rel_gap": 0})
    want["plan"] = {"profit": round(-s.fun), "use": use, "gain": gain, "cap": cap, "lot": lot, "top": top}
    table("products.csv", ["product", "profit"] + [f"hours_machine_{k+1}" for k in range(K)] + ["smallest_lot", "largest_lot"], [[f"P{p+1}", gain[p], *use[p], lot[p], top[p]] for p in range(P)])
    table("machines.csv", ["machine", "hours"], [[k + 1, cap[k]] for k in range(K)])
    # 3 paths in a grid
    S = 34
    g = [["#" if R.random() < 0.13 and i + j not in (0, 1, 2 * S - 2, 2 * S - 3) else "." for j in range(S)] for i in range(S)]
    ways = {}
    for i in range(S):
        for j in range(S):
            if g[i][j] == "#":
                ways[i, j] = (0, 0); continue
            if i == j == 0:
                ways[i, j] = (1, 0); continue
            z = (0, 0)
            ways[i, j] = (sum(ways.get((i - 1, j), z)) + sum(ways.get((i, j - 1), z)), ways.get((i - 1, j - 1), z)[0])
    want["paths"] = str(sum(ways[S - 1, S - 1]))
    put("grid.txt", "\n".join("".join(r) for r in g) + "\n")
    # 4 Markov chain
    names = ["new", "check", "repair", "wait", "test", "done", "scrap"]
    W = [[R.randint(0, 6) if i != j else R.randint(0, 2) for j in range(7)] for i in range(5)]
    for i in range(5):
        W[i][(i + 1) % 6 if i < 4 else 5] += 3
    T = [[Fraction(v, sum(r)) for v in r] for r in W]
    import sympy
    Q = sympy.Matrix(5, 5, lambda i, j: sympy.Rational(T[i][j].numerator, T[i][j].denominator))
    F = (sympy.eye(5) - Q).inv()
    want["chain"] = {"steps": str(sum(F[0, j] for j in range(5))), "scrap": str(sum(F[0, j] * sympy.Rational(T[j][6].numerator, T[j][6].denominator) for j in range(5)))}
    table("moves.csv", ["from"] + names, [[names[i], *W[i]] for i in range(5)])
    # 5 regression
    n = 420
    x1, x2 = N.normal(50, 9, n).round(2), N.gamma(3, 2, n).round(2)
    grp = N.choice(list("ABCD"), n)
    eff = dict(zip("ABCD", N.normal(0, 3, 4)))
    y = (12 + 0.4 * x1 - 1.1 * x2 + 0.035 * x1 * x2 + [eff[q] for q in grp] + N.normal(0, 4, n)).round(2)
    gone = set(N.choice(n, 17, replace=False).tolist())
    table("study.csv", ["id", "group", "dose", "age", "result"], [[i + 1, grp[i], x1[i], None if i in gone and i % 2 else x2[i], None if i in gone and not i % 2 else y[i]] for i in range(n)])
    k = np.array([i not in gone for i in range(n)])
    c1, c2 = x1[k] - x1[k].mean(), x2[k] - x2[k].mean()
    X = np.column_stack([np.ones(k.sum()), c1, c2, c1 * c2] + [(grp[k] == q).astype(float) for q in "ABD"])
    B, *_ = np.linalg.lstsq(X, y[k], rcond=None)
    e = y[k] - X @ B
    df = len(e) - X.shape[1]
    XI = np.linalg.inv(X.T @ X)
    h = np.einsum("ij,jk,ik->i", X, XI, X)
    V = XI @ (X.T * (e / (1 - h)) ** 2) @ X @ XI
    se = np.sqrt(np.diag(V))
    q = stats.t.ppf(0.995, df)
    want["study"] = {"n": int(k.sum()), "dose": B[1], "dose_error": se[1], "interaction": B[3], "interaction_p": 2 * stats.t.sf(abs(B[3] / se[3]), df), "dose_low": B[1] - q * se[1], "dose_high": B[1] + q * se[1]}
    # 6 differential equation
    mu, w = R.randint(12, 30) / 10, R.randint(11, 19) / 10
    f = lambda t, v: [v[1], mu * (1 - v[0] ** 2) * v[1] - v[0] + 0.8 * math.cos(w * t)]
    up = lambda t, v: v[0]
    up.direction = 1
    s = integrate.solve_ivp(f, [0, 25], [1.5, 0], method="DOP853", rtol=1e-13, atol=1e-14, events=up)
    want["motion"] = {"x25": s.y[0][-1], "zero": s.t_events[0][1]}
    # 7 number theory
    from sympy.ntheory import discrete_log, primitive_root, nextprime
    p = nextprime(R.randint(10**11, 9 * 10**11))
    g0, ex = primitive_root(p), R.randint(10**9, p - 2)
    h0 = pow(g0, ex, p)
    ms = [nextprime(R.randint(900, 5000) * 7 + i * 40000) for i in range(4)]
    z = R.randint(10**14, 10**15) % math.prod(ms)
    want["numbers"] = {"exponent": ex, "smallest": z}
    want["clue"] = {"p": int(p), "g": int(g0), "h": int(h0), "rest": [[int(m), z % int(m)] for m in ms]}
    # 8 network
    import networkx as nx
    V8 = [f"N{i}" for i in range(24)]
    G, rows = nx.DiGraph(), {}
    for i in range(24):
        for j in R.sample(range(24), 5):
            if i != j and (j, i) not in rows:
                rows[i, j] = R.randint(4, 40)
    for (i, j), v in rows.items():
        G.add_edge(V8[i], V8[j], capacity=v)
    flow, _ = nx.maximum_flow(G, "N0", "N23")
    want["network"] = {"flow": flow, "edges": [[V8[i], V8[j], v] for (i, j), v in rows.items()]}
    table("network.csv", ["from", "to", "capacity"], want["network"]["edges"])
    put("tasks.txt", f"""A. system.txt holds nine linear equations in x1 to x9. The number after the bar is the right side.
B. products.csv and machines.csv describe a factory. A product is either not made at all or in whole units between its smallest and largest lot. No machine may work longer than its hours. The profit should be as large as possible.
C. grid.txt is a map. A walker starts in the upper left corner and wants to reach the lower right corner. The allowed steps are in the conventions. # cannot be entered.
D. moves.csv counts how often a part went from one state to the next. The shares of a row are the probabilities. A part starts as "new" and ends as "done" or "scrap".
E. study.csv: result is explained by dose, age, the product of dose and age, and the group. The conventions say how.
F. x'' = {mu}(1 - x^2)x' - x + 0.8 cos({w} t) with x(0) = 1.5 and x'(0) = 0.
G. Find the smallest e >= 0 with {g0}^e = {h0} modulo {p}. And find the smallest n >= 0 that leaves {", ".join(f"{z % int(m)} when divided by {m}" for m in ms)}.
H. network.csv is a network of pipes with a direction and a capacity. As much as possible should flow from N0 to N23.
""")
    say.update({5: "Exact results are written as fractions in lowest terms such as -17/4, and whole numbers without a denominator. Never as decimals.",
        13: "On a map the walker moves one field right, one field down, or one field diagonally right and down. Two diagonal steps never follow each other directly.",
        21: "In a regression, rows with a missing value are left out first. After that dose and age are centered by subtracting their mean, and the product is formed from the centered values. Group C is the reference group.",
        30: "Standard errors in a regression are the robust ones of type HC3. Intervals have a confidence of 99 percent and use the t distribution.",
        38: "The first crossing counts only when a curve goes upwards through zero. The start of a curve is no crossing. When the second upward crossing is asked for, count in the same way."})


def physics_job():
    # stopwatch, pendulum
    slow, ball = R.randint(6, 18) / 1000, R.randint(20, 48)
    g = R.randint(97950, 98350) / 10000
    rows, ls, ts = [], [], []
    for L in sorted(R.sample(range(300, 1900, 25), 9)):
        good = []
        for run in range(1, 7):
            t = 10 * 2 * math.pi * math.sqrt((L + ball / 2) / 1000 / g) / (1 + slow) + N.normal(0, 0.05)
            note = ""
            if R.random() < 0.09:
                t += R.choice([-2, 2]) * R.uniform(0.6, 1.0); note = "x"
            t = round(t, 2)
            rows.append([L, run, t, note])
            if not note:
                good.append(t)
        ls.append((L + ball / 2) / 1000); ts.append(np.mean(good) * (1 + slow) / 10)
    table("pendulum.csv", ["string_mm", "run", "ten_swings_s", "note"], rows)
    ls, T2 = np.array(ls), np.array(ts) ** 2
    k = (ls @ T2) / (ls @ ls)
    uk = math.sqrt(((T2 - k * ls) ** 2).sum() / (len(ls) - 1) / (ls @ ls))
    want["pendulum"] = {"g": 4 * math.pi**2 / k, "uncertainty": 4 * math.pi**2 / k**2 * uk}
    # decay
    tau, half, back = R.randint(60, 220) * 1e-6, R.randint(140, 420), R.uniform(3, 9)
    lam = math.log(2) / half
    tt = np.arange(0, 1500, 30)
    cs = []
    for t in tt:
        n = R.randint(3600, 3601) * math.exp(-lam * t) + back
        cs.append(int(N.poisson(10 * n / (1 + n * tau))))
    bg = [int(v) for v in N.poisson(back * 60, 15)]
    table("decay.csv", ["start_s", "counts_in_10_s"], list(zip(tt.tolist(), cs)))
    table("background.csv", ["minute", "counts_in_60_s"], [[i + 1, v] for i, v in enumerate(bg)])
    m = np.array(cs) / 10
    net = m / (1 - m * tau) - np.mean(bg) / 60
    ok = net > 0
    W = np.array(cs)[ok]
    x, y = tt[ok], np.log(net[ok])
    xm, ym = np.average(x, weights=W), np.average(y, weights=W)
    sl = np.sum(W * (x - xm) * (y - ym)) / np.sum(W * (x - xm) ** 2)
    want["decay"] = {"half_life_s": -math.log(2) / sl, "background_per_s": float(np.mean(bg) / 60)}
    # ball with drag
    mass, d, cd, v0, ang, h0 = R.randint(40, 460) / 1000, R.randint(40, 220) / 1000, R.randint(38, 52) / 100, R.randint(18, 42), R.randint(25, 60), R.randint(5, 25) / 10
    Tc, press, off = R.randint(160, 270) / 10, R.randint(960, 1030), R.choice([-0.6, -0.4, 0.5, 0.8])
    rho = press * 100 / (287.05 * (Tc + off + 273.15))
    q = rho * cd * math.pi * d * d / 8 / mass
    G0 = 9.81
    land = lambda t, s: s[1]
    land.terminal, land.direction = True, -1
    peak = lambda t, s: s[3]
    s = integrate.solve_ivp(lambda t, s: [s[2], s[3], -q * math.hypot(s[2], s[3]) * s[2], -G0 - q * math.hypot(s[2], s[3]) * s[3]], [0, 60], [0, h0, v0 * math.cos(math.radians(ang)), v0 * math.sin(math.radians(ang))], rtol=1e-11, atol=1e-12, events=[land, peak])
    want["ball"] = {"distance_m": s.y_events[0][0][0], "flight_time_s": s.t_events[0][0], "highest_point_m": s.y_events[1][0][1], "speed_at_impact_m_s": math.hypot(*s.y_events[0][0][2:])}
    put("ball.json", dumps({"mass_g": round(mass * 1000), "diameter_mm": round(d * 1000), "drag_coefficient": cd, "speed_m_s": v0, "angle_deg": ang, "height_of_throw_m": h0, "thermometer_shows_C": Tc, "pressure_hPa": press}))
    # lens
    f0 = R.randint(80, 220)
    rows = []
    for a in R.sample(range(int(f0 * 1.4), f0 * 5, 7), 11):
        rows.append([a, round(1 / (1 / f0 - 1 / a) * (1 + N.normal(0, 0.012)), 1), ""])
    bad = R.randrange(11)
    rows[bad][1], rows[bad][2] = round(rows[bad][1] * 1.5, 1), "x"
    fs = [1 / (1 / a + 1 / b) for a, b, n in rows if not n]
    table("lens.csv", ["object_mm", "image_mm", "note"], rows)
    want["lens"] = {"focal_length_mm": float(np.mean(fs)), "uncertainty_mm": float(np.std(fs, ddof=1) / math.sqrt(len(fs)))}
    # signal
    rate, n = 2000, 6000
    fr = sorted(R.uniform(a, b) for a, b in [(20, 60), (90, 200), (260, 700)])
    am = [R.uniform(0.6, 3) for _ in fr]
    t = np.arange(n) / rate
    sig = sum(a * np.sin(2 * math.pi * f * t + R.uniform(0, 6)) for a, f in zip(am, fr)) + 0.9 * t + N.normal(0, 0.5, n)
    table("signal.csv", ["volt"], [[f"{v:.4f}"] for v in sig])
    want["signal"] = [[f, a] for f, a in zip(fr, am)]
    # comet
    a_, ec, days = R.randint(25, 90) / 10, R.randint(60, 93) / 100, R.randint(150, 900)
    GM, AU = 1.32712440018e20, 1.495978707e11
    Mn = math.sqrt(GM / (a_ * AU) ** 3) * days * 86400
    Mn = Mn % (2 * math.pi)
    E = optimize.brentq(lambda E: E - ec * math.sin(E) - Mn, 0, 2 * math.pi, xtol=1e-14)
    r = a_ * (1 - ec * math.cos(E))
    nu = math.degrees(2 * math.atan2(math.sqrt(1 + ec) * math.sin(E / 2), math.sqrt(1 - ec) * math.cos(E / 2))) % 360
    want["comet"] = {"distance_au": r, "speed_km_s": math.sqrt(GM * (2 / (r * AU) - 1 / (a_ * AU))) / 1000, "true_anomaly_deg": nu}
    put("comet.json", dumps({"semi_major_axis_au": a_, "eccentricity": ec, "days_after_perihelion": days}))
    # wall
    k1, d1, k2, d2, hc, em, Ti, Ta = R.randint(12, 24) / 10, R.randint(8, 25) / 100, R.randint(3, 9) / 100, R.randint(4, 14) / 100, R.randint(8, 25), R.randint(75, 95) / 100, R.randint(350, 620), R.randint(12, 28)
    res = d1 / k1 + d2 / k2
    bal = lambda s: (Ti - s) / res - hc * (s - Ta) - em * 5.670374419e-8 * ((s + 273.15) ** 4 - (Ta + 273.15) ** 4)
    s0 = optimize.brentq(bal, Ta, Ti)
    want["wall"] = {"outside_C": s0, "between_layers_C": Ti - (Ti - s0) / res * d1 / k1, "heat_flow_W_m2": (Ti - s0) / res}
    put("wall.json", dumps({"inside_surface_C": Ti, "air_and_surroundings_C": Ta, "inner_layer": {"thickness_mm": round(d1 * 1000), "conductivity_W_mK": k1}, "outer_layer": {"thickness_mm": round(d2 * 1000), "conductivity_W_mK": k2}, "convection_W_m2K": hc, "emissivity": em}))
    # resistor network
    nn, E8 = 11, []
    for i in range(nn - 1):
        E8.append([i, i + 1, R.choice([10, 22, 33, 47, 68, 100, 150, 220])])
    while len(E8) < 21:
        i, j = R.sample(range(nn), 2)
        if [i, j] not in [e[:2] for e in E8]:
            E8.append([i, j, R.choice([10, 22, 33, 47, 68, 100, 150, 220, 330])])
    cold = R.randint(30, 80)
    Lp = np.zeros((nn, nn))
    al = 0.0039 * (cold - 20)
    for i, j, o in E8:
        c = 1 / (o * (1 + al)); Lp[i, i] += c; Lp[j, j] += c; Lp[i, j] -= c; Lp[j, i] -= c
    U, src = 24.0, nn - 1
    v = np.zeros(nn); v[src] = U
    ix = list(range(1, nn - 1))
    v[ix] = np.linalg.solve(Lp[np.ix_(ix, ix)], -Lp[np.ix_(ix, [src])] @ [U])
    I = float(Lp[src] @ v)
    pw = [(v[i] - v[j]) ** 2 / (o * (1 + al)) for i, j, o in E8]
    want["circuit"] = {"total_resistance_ohm": U / I, "hottest": f"R{int(np.argmax(pw)) + 1}", "hottest_power_W": max(pw)}
    table("circuit.csv", ["name", "from_node", "to_node", "ohm_at_20_C"], [[f"R{i+1}", *e] for i, e in enumerate(E8)])
    say.update({4: f"The stopwatch of the lab runs slow. For every second it shows, {1 + slow:.3f} seconds have really passed.",
        11: f"The string of the pendulum is measured from the hook to the top of the ball. The ball has a diameter of {ball} mm, and its center is what counts.",
        16: "Readings with an x in the column note were disturbed and are never used.",
        22: f"The counter is blind for {tau * 1e6:.0f} microseconds after each pulse. The true rate is n = m / (1 - m t) for a measured rate m. The background is so low that it needs no such correction. It is taken off after the correction.",
        27: "The pendulum line is the square of the period of one swing, averaged over the good runs of a length, against the length. It goes through the origin and is fitted by ordinary least squares. The standard uncertainty of a slope through the origin has n - 1 in the denominator, where n is the number of lengths.",
        33: "For a decay, the logarithm of the net rate is fitted by a straight line. Each point has its raw number of counts as its weight. Times are the start times.",
        39: f"The thermometer in the hall is wrong. {'Add' if off > 0 else 'Subtract'} {abs(off)} degrees {'to' if off > 0 else 'from'} what it shows. Dry air is an ideal gas with 287.05 J/(kg K). For throws we use 9.81 m/s2.",
        45: f"The box with the resistors is held at {cold} degrees C. Their resistance grows by 0.39 percent of the value at 20 degrees for each degree above 20. Node 0 is ground and the 24 volt source is at node {src}.",
        50: "For orbits we use GM = 1.32712440018e20 m3/s2 for the Sun and 1 AU = 1.495978707e11 m. The Stefan Boltzmann constant is 5.670374419e-8 W/(m2 K4), and 0 degrees C are 273.15 K."})


def engineering_job():
    gf, qf, gm, lim, fy, Em = 1.35, 1.5, R.choice([1.05, 1.1, 1.15]), R.choice([250, 300, 350, 400]), R.choice([235, 275, 355]), 210000
    span = R.randint(60, 110) / 10
    loads = [["even", "dead", 0, span, R.randint(20, 60) / 10], ["even", "live", round(span * R.randint(1, 3) / 10, 2), round(span * R.randint(6, 9) / 10, 2), R.randint(30, 90) / 10]]
    for i in range(4):
        loads.append(["point", R.choice(["dead", "live"]), round(span * (0.15 + 0.2 * i + R.uniform(0, 0.12)), 2), None, R.randint(40, 180) / 10])
    table("beam loads.csv", ["kind", "type", "from_m", "to_m", "value"], loads)
    X = np.linspace(0, span, 20001)
    dx = X[1] - X[0]

    def moment(items):
        M = np.zeros_like(X); VV = np.zeros_like(X)
        for k, _, a, b, v in items:
            if k == "point":
                M += np.where(X <= a, v * (span - a) / span * X, v * a / span * (span - X))
                VV += np.where(X < a, v * (span - a) / span, -v * a / span)
            else:
                tot, c = v * (b - a), (a + b) / 2
                A = tot * (span - c) / span
                M += A * X - v / 2 * (np.clip(X - a, 0, None) ** 2 - np.clip(X - b, 0, None) ** 2)
                VV += A - v * (np.clip(X - a, 0, None) - np.clip(X - b, 0, None))
        return M, VV
    names, seen = [], []
    for fam, kf in (("HA", 1.0), ("HB", 1.45), ("IP", 0.62)):
        for h in range(120, 420, 20):
            m_ = kf * (0.0009 * h * h + 0.09 * h) * R.uniform(0.93, 1.07)
            W = m_ * h * 0.0405 * R.uniform(0.95, 1.05)
            names.append([f"{fam} {h}", round(m_, 1), h, round(W * h / 20, 0), round(W, 1)])
    R.shuffle(names)

    def judge(sec):
        own = ["even", "dead", 0, span, sec[1] * 9.81 / 1000]
        f = [[k, t, a, b, v * (gf if t == "dead" else qf)] for k, t, a, b, v in loads + [own]]
        M, VV = moment(f)
        Ms, _ = moment(loads + [own])
        # deflection by integrating the curvature twice
        cu = Ms * 1e6 / (Em * sec[3] * 1e4)
        th = np.r_[0, np.cumsum((cu[1:] + cu[:-1]) / 2)] * dx * 1000
        y = np.r_[0, np.cumsum((th[1:] + th[:-1]) / 2)] * dx * 1000
        w = np.abs(y - y[-1] * X / span).max()
        return M.max(), np.abs(VV).max(), M.max() * 1e6 / (sec[4] * 1e3) / (fy / gm), w
    good = []
    for s in names:
        M, VV, u, w = judge(s)
        if u <= 1 and w <= span * 1000 / lim:
            good.append((s[1], s[0], M, VV, u, w))
    best = min(good)
    want["beam"] = {"section": best[1], "largest_moment_kNm": best[2], "largest_shear_kN": best[3], "utilization": best[4], "deflection_mm": best[5]}
    book("sections.xlsx", "Sections", [["name", "kg per m", "height mm", "I cm4", "W cm3"]] + names)
    # truss
    bays, wd, ht = R.choice([5, 6, 7]), R.randint(18, 30) / 10, R.randint(15, 28) / 10
    J = {f"B{i}": (i * wd, 0.0) for i in range(bays + 1)} | {f"T{i}": (i * wd, ht) for i in range(1, bays)}
    mem = [(f"B{i}", f"B{i+1}") for i in range(bays)] + [(f"T{i}", f"T{i+1}") for i in range(1, bays - 1)] + [(f"B{i}", f"T{i}") for i in range(1, bays)] + [("B0", "T1"), (f"T{bays-1}", f"B{bays}")] + [(f"T{i}", f"B{i+1}") for i in range(1, bays - 1)]
    F = {f"T{i}": (R.randint(0, 6), -R.randint(5, 40)) for i in range(1, bays)}
    jn = list(J)
    A = np.zeros((2 * len(jn), len(mem) + 3)); rhs = np.zeros(2 * len(jn))
    for k, (a, b) in enumerate(mem):
        L = math.dist(J[a], J[b]); cx, cy = (J[b][0] - J[a][0]) / L, (J[b][1] - J[a][1]) / L
        A[2 * jn.index(a), k], A[2 * jn.index(a) + 1, k], A[2 * jn.index(b), k], A[2 * jn.index(b) + 1, k] = cx, cy, -cx, -cy
    A[0, -3] = A[1, -2] = 1; A[2 * jn.index(f"B{bays}") + 1, -1] = 1
    for j, (fx, fy_) in F.items():
        rhs[2 * jn.index(j)], rhs[2 * jn.index(j) + 1] = -fx, -fy_
    S = np.linalg.solve(A, rhs)
    want["truss"] = [[f"{a}-{b}", S[k]] for k, (a, b) in enumerate(mem)]
    put("truss.json", dumps({"joints_m": {k: list(v) for k, v in J.items()}, "members": [f"{a}-{b}" for a, b in mem], "loads_kN": {k: {"x": v[0], "y": v[1]} for k, v in F.items()}, "supports": {"B0": "fixed in x and y", f"B{bays}": "fixed in y, free in x"}}))
    # pipes in parallel plus common pipe, pump
    rho, nu, eps, eta = 998.0, 1.0e-6, R.choice([0.05, 0.1, 0.15]), R.randint(62, 80) / 100
    Q, H = R.randint(18, 60) / 3600, R.randint(8, 30)
    pipes = [["common", R.randint(60, 200), 125, R.randint(20, 60) / 10], ["branch A", R.randint(80, 220), 80, R.randint(20, 90) / 10], ["branch B", R.randint(50, 160), 65, R.randint(20, 90) / 10]]
    def drop(p, q):
        D = p[2] / 1000; v = q / (math.pi * D * D / 4); Re = v * D / nu
        if Re < 1: return 0
        f = optimize.brentq(lambda f: 1 / math.sqrt(f) + 2 * math.log10(eps / 1000 / D / 3.7 + 2.51 / (Re * math.sqrt(f))), 1e-3, 0.2, xtol=1e-14)
        return (f * p[1] / D + p[3]) * rho * v * v / 2
    qa = optimize.brentq(lambda q: drop(pipes[1], q) - drop(pipes[2], Q - q), Q * 0.01, Q * 0.99, xtol=1e-14)
    dp = drop(pipes[0], Q) + drop(pipes[1], qa)
    want["pipes"] = {"flow_A_m3_h": qa * 3600, "flow_B_m3_h": (Q - qa) * 3600, "pressure_loss_kPa": dp / 1000, "pump_power_kW": (dp + rho * 9.81 * H) * Q / eta / 1000}
    put("pipes.json", dumps({"flow_m3_h": round(Q * 3600), "lift_m": H, "pipes": [dict(zip(["name", "length_m", "inner_diameter_mm", "sum_of_fitting_losses_zeta"], p)) for p in pipes], "layout": "The common pipe is followed by branch A and branch B side by side, which meet again at the end."}))
    # tolerance
    parts = [["housing", R.randint(1200, 1500) / 10, 0.1, -0.05, "+"]] + [[n, R.randint(150, 330) / 10, R.choice([0.02, 0.05]), -R.choice([0.03, 0.05, 0.08]), "-"] for n in ("bearing left", "spacer", "gear", "bearing right")]
    parts[0][1] = round(sum(p[1] for p in parts[1:]) + R.randint(2, 9) / 10, 1)
    table("tolerances.csv", ["part", "size_mm", "upper_mm", "lower_mm", "direction"], parts)
    sg = lambda p: 1 if p[4] == "+" else -1
    mid = sum(sg(p) * (p[1] + (p[2] + p[3]) / 2) for p in parts)
    rss = math.sqrt(sum(((p[2] - p[3]) / 2) ** 2 for p in parts))
    lo = sum((p[1] + p[3]) if sg(p) > 0 else -(p[1] + p[2]) for p in parts); hi = sum((p[1] + p[2]) if sg(p) > 0 else -(p[1] + p[3]) for p in parts)
    want["gap"] = {"smallest_mm": lo, "largest_mm": hi, "statistical_smallest_mm": mid - rss, "statistical_largest_mm": mid + rss}
    # fatigue
    cls, slope = R.choice([71, 80, 90, 100, 112]), 3
    spec = [[r, R.randint(200, 90000) * 10] for r in sorted(R.sample(range(25, 190, 5), 8), reverse=True)]
    table("stress ranges per year.csv", ["range_MPa", "cycles"], spec)
    cut = 0.549 * cls * (2 / 5) ** (1 / 3) if False else round(0.4 * cls, 1)
    dmg = sum(n / (2e6 * (cls / r) ** slope) for r, n in spec if r >= cut)
    want["fatigue"] = {"damage_per_year": dmg, "life_years": 1 / dmg}
    # nested parts list
    base = {f"X{i:02d}": [R.randint(5, 900) / 100, R.randint(10, 4000) / 100] for i in range(1, 25)}
    asm, order = {}, []
    for lvl, cnt in ((1, 7), (2, 4), (3, 1)):
        new = []
        for i in range(cnt):
            nm = f"A{lvl}{i+1}"
            kids = R.sample(sorted(base), 4) + ([x for x in order if x.startswith(f"A{lvl-1}")][i * 2:i * 2 + 2] if lvl == 2 else [x for x in order if x[0] == "A" and x[1] in "12"][-5:] if lvl == 3 else [])
            asm[nm] = [[k, R.randint(1, 6)] for k in kids]; new.append(nm)
        order += new
    top = order[-1]; cnts = {}
    def walk(n, q):
        for k, m in asm[n]:
            if k in asm: walk(k, q * m)
            else: cnts[k] = cnts.get(k, 0) + q * m
    walk(top, 1)
    rows = [[a, k, q] for a in asm for k, q in asm[a]]; R.shuffle(rows)
    table("assemblies.csv", ["assembly", "contains", "quantity"], rows)
    table("parts.csv", ["part", "kg", "price"], [[k, *v] for k, v in base.items()])
    want["order"] = {"top": top, "rows": [[k, cnts[k]] for k in sorted(cnts)], "kg": sum(cnts[k] * base[k][0] for k in cnts), "price": sum(cnts[k] * base[k][1] for k in cnts)}
    # controller
    import control
    while True:
        K, t1, t2, kp, ki, kd = R.randint(8, 30) / 10, R.randint(20, 60) / 10, R.randint(5, 18) / 10, R.randint(15, 50) / 10, R.randint(4, 16) / 10, R.randint(5, 20) / 10
        sys_ = control.feedback(control.tf([kd, kp, ki], [1, 0]) * control.tf([K], np.polymul([t1, 1], [t2, 1])), 1)
        t = np.linspace(0, 120, 240001)
        t, y = control.step_response(sys_, t)
        out = np.where(np.abs(y - 1) > 0.02)[0]
        if np.all(sys_.poles().real < 0) and y.max() > 1.06 and out[-1] < 200000: break
    want["control"] = {"overshoot_percent": (y.max() - 1) * 100, "settling_time_s": t[out[-1] + 1]}
    put("controller.json", dumps({"plant": f"{K} / (({t1} s + 1)({t2} s + 1))", "controller": f"{kp} + {ki}/s + {kd} s, unity feedback, ideal derivative"}))
    say.update({7: f"Dead loads are multiplied by {gf} and live loads by {qf} for strength. For deflection the loads are not multiplied. The weight of the beam itself is a dead load and always counts, with 9.81 N/kg.",
        14: f"The bending stress may not be larger than the yield strength of {fy} MPa divided by {gm}. E is {Em} MPa.",
        20: f"The deflection of a beam may not be larger than its span divided by {lim}. Of all sections that fit, the lightest one is taken.",
        28: f"Pipes have a roughness of {eps} mm. The friction factor is the one of Colebrook, not of an approximation. Water has 998 kg/m3 and 1.0e-6 m2/s. The pump has an efficiency of {eta:.2f}.",
        35: f"The welds of the frame belong to class {cls}. That is the stress range in MPa that is endured 2 million times. The slope is 3, and a range below {cut} MPa does no damage. Damages are added.",
        42: "In a chain of tolerances the statistical gap is the middle of the tolerance fields plus and minus the root of the sum of the squared half widths.",
        48: "The settling time is the time after which the step response stays within 2 percent of the final value.",
        53: "In a truss a tension force is positive and a compression force is negative."})
    want["span"] = span
    put("beam.txt", f"The beam rests on two supports, {span} m apart. The loads are in beam loads.csv: point loads in kN, even loads in kN/m.\n")


SEATS = {}


def code_job():
    # A small package with faults that the visible tests catch only in part.
    good = {
     "money.py": '''"""Amounts in cents."""\n\n\ndef parse(text):\n    """'1,234.50' -> 123450, '-3' -> -300, '(12.05)' -> -1205"""\n    t = text.strip().replace(",", "")\n    sign = 1\n    if t.startswith("(") and t.endswith(")"):\n        sign, t = -1, t[1:-1]\n    if t.startswith("-"):\n        sign, t = -sign, t[1:]\n    whole, _, part = t.partition(".")\n    return sign * (int(whole or 0) * 100 + int((part + "00")[:2]))\n\n\ndef share(total, parts):\n    """Splits cents by weights. The rest goes to the largest remainders, the first one wins a tie. The sum is always exact."""\n    s = sum(parts)\n    out = [total * p // s for p in parts]\n    rest = total - sum(out)\n    order = sorted(range(len(parts)), key=lambda i: (-(total * parts[i] % s), i))\n    for i in order[:rest]:\n        out[i] += 1\n    return out\n''',
     "stock.py": '''"""First in, first out."""\n\n\nclass Stock:\n    def __init__(self):\n        self.lots = []\n\n    def buy(self, count, price):\n        self.lots.append([count, price])\n\n    def sell(self, count):\n        """Gives the cost of what was sold. Raises ValueError and changes nothing when there is not enough."""\n        if count > sum(n for n, _ in self.lots):\n            raise ValueError("not enough")\n        cost = 0\n        while count:\n            lot = self.lots[0]\n            take = min(count, lot[0])\n            cost += take * lot[1]\n            lot[0] -= take\n            count -= take\n            if not lot[0]:\n                self.lots.pop(0)\n        return cost\n''',
     "calendar_days.py": '''"""Working days."""\nfrom datetime import date, timedelta\n\n\ndef add_days(start, count, holidays=()):\n    """The day that is count working days after start (before it when count is negative). Weekends and holidays do not count."""\n    step = 1 if count >= 0 else -1\n    day, left = start, abs(count)\n    while left:\n        day += timedelta(days=step)\n        if day.weekday() < 5 and day not in holidays:\n            left -= 1\n    return day\n\n\ndef month_end(day):\n    """The last day of the month of a day."""\n    nxt = date(day.year + day.month // 12, day.month % 12 + 1, 1)\n    return nxt - timedelta(days=1)\n''',
     "cache.py": '''"""A cache that forgets the entry that was not used for the longest time."""\nfrom collections import OrderedDict\n\n\nclass Cache:\n    def __init__(self, size):\n        self.size, self.data = size, OrderedDict()\n\n    def get(self, key, default=None):\n        if key not in self.data:\n            return default\n        self.data.move_to_end(key)\n        return self.data[key]\n\n    def put(self, key, value):\n        self.data[key] = value\n        self.data.move_to_end(key)\n        while len(self.data) > self.size:\n            self.data.popitem(last=False)\n''',
    }
    bad = {"money.py": [("sign, t = -sign, t[1:]", "sign, t = -1, t[1:]"), ("-(total * parts[i] % s), i)", "total * parts[i] % s, i)"), ('(part + "00")[:2]', '(part or "0")[:2]')],
           "stock.py": [("        if count > sum(n for n, _ in self.lots):\n            raise ValueError(\"not enough\")\n", ""), ("            lot = self.lots[0]\n", "            if not self.lots:\n                raise ValueError(\"not enough\")\n            lot = self.lots[-1]\n"), ("self.lots.pop(0)", "self.lots.pop()")],
           "calendar_days.py": [("day.weekday() < 5 and day not in holidays", "day.weekday() < 5"), ("date(day.year + day.month // 12, day.month % 12 + 1, 1)", "date(day.year, day.month % 12 + 1, 1)")],
           "cache.py": [("        self.data.move_to_end(key)\n        return", "        return"), ("        self.data.move_to_end(key)\n        while", "        while")]}
    for f, t in good.items():
        for a, b in bad[f]:
            assert t.count(a) == 1, (f, a)
            t = t.replace(a, b)
        put("ledger/" + f, t)
    put("ledger/__init__.py", "")
    put("tests/test_ledger.py", '''import unittest\nfrom datetime import date\nfrom ledger import money, stock, calendar_days, cache\n\n\nclass T(unittest.TestCase):\n    def test_parse(self):\n        self.assertEqual(money.parse("1,234.5"), 123450)\n\n    def test_share(self):\n        self.assertEqual(money.share(100, [1, 1, 1]), [34, 33, 33])\n\n    def test_fifo(self):\n        s = stock.Stock()\n        s.buy(2, 10)\n        s.buy(2, 30)\n        self.assertEqual(s.sell(3), 50)\n\n    def test_days(self):\n        self.assertEqual(calendar_days.add_days(date(2026, 12, 24), 1, {date(2026, 12, 25)}), date(2026, 12, 28))\n\n    def test_cache(self):\n        c = cache.Cache(2)\n        c.put("a", 1)\n        c.put("b", 2)\n        c.get("a")\n        c.put("c", 3)\n        self.assertEqual(c.get("a"), 1)\n\n\nif __name__ == "__main__":\n    unittest.main()\n''')
    # access log
    routes = ["/api/cart", "/api/search", "/api/orders", "/login", "/static/app.js"]
    lat, fails, mins, bots = {r: [] for r in routes}, {r: 0 for r in routes}, {}, 0
    with gzip.open(os.path.join(SRC, "access.log.gz"), "wt", encoding="utf-8", newline="\n") as f:
        s = 0
        for i in range(60000):
            s += R.choice([0, 1, 1, 2])
            r = R.choices(routes, [3, 5, 2, 1, 6])[0]
            storm = 30000 < i < 31200
            st = R.choices([200, 301, 404, 500, 503], [90, 3, 3, 1 + 12 * storm, 1 + 8 * storm])[0]
            ms = max(1, int(R.lognormvariate(3.2 + routes.index(r) * 0.25, 0.7)))
            bot = R.random() < 0.08
            hh, mm, ss = s // 3600 % 24, s // 60 % 60, s % 60
            tz = "+0200" if i % 2 else "+0000"
            hs = (hh + (2 if i % 2 else 0)) % 24
            dd = 14 + s // 86400 + (1 if i % 2 and hh >= 22 else 0)
            q = "?q=" + R.choice(["lamp", "desk", "chair"]) if r == "/api/search" else ""
            f.write(f'10.0.{i % 200}.{i % 251} - - [{dd}/Nov/2026:{hs:02d}:{mm:02d}:{ss:02d} {tz}] "GET {r}{q} HTTP/1.1" {st} {R.randint(200, 9000)} "-" "{"ShopBot/2.1 (health check)" if bot else "Mozilla/5.0"}" {ms}ms\n')
            if bot: continue
            lat[r].append(ms); fails[r] += st >= 500
            if st >= 500:
                k = f"2026-11-{14 + s // 86400:02d}T{hh:02d}:{mm:02d}"; mins[k] = mins.get(k, 0) + 1
    pct = lambda v: sorted(v)[math.ceil(0.95 * len(v)) - 1]
    want["log"] = {"routes": {r: {"requests": len(lat[r]), "p95_ms": pct(lat[r]), "error_rate": fails[r] / len(lat[r])} for r in routes}, "minutes": [k for k, v in mins.items() if v == max(mins.values())]}
    # database, twice: the visible one and one for the check
    for name, seed in (("shop.db", 1), ("../hidden.db", 2)):
        r = random.Random(SEED * 7 + seed); p = os.path.join(SRC, name)
        d = sqlite3.connect(p)
        d.executescript("create table customers(id integer primary key,name text,country text);create table orders(id integer primary key,customer_id int,day text,status text);create table lines(order_id int,product text,count int,price_cents int)")
        d.executemany("insert into customers values(?,?,?)", [(i, f"Customer {i}", r.choice(["DE", "FR", "PL", None])) for i in range(1, 161)])
        oid = 0
        for c in range(1, 161):
            if c % 11 == 0: continue
            for _ in range(r.randint(1, 9)):
                oid += 1
                d.execute("insert into orders values(?,?,?,?)", (oid, c, f"2026-{r.randint(1, 12):02d}-{r.randint(1, 28):02d}", r.choice(["paid", "paid", "paid", "cancelled", "returned"])))
                d.executemany("insert into lines values(?,?,?,?)", [(oid, r.choice("ABCDEF"), r.randint(1, 5), r.randint(99, 9900)) for _ in range(r.randint(1, 4))])
        d.commit(); d.close()
    import base64
    hidden = os.path.join(SRC, "../hidden.db")
    want["hidden"] = base64.b64encode(open(hidden, "rb").read()).decode()
    os.remove(hidden)
    # history with one bad commit
    repo = os.path.join(SRC, "history"); os.makedirs(repo)
    env = {**os.environ, "GIT_CONFIG_GLOBAL": os.devnull, "GIT_CONFIG_NOSYSTEM": "1", **{f"GIT_{a}_{b}": v for a in ("AUTHOR", "COMMITTER") for b, v in (("NAME", "Team"), ("EMAIL", "team@example.com"))}}
    git = lambda *a, **k: subprocess.run(["git", "-c", "core.autocrlf=false", *a], cwd=repo, env={**env, **k}, check=True, capture_output=True, text=True).stdout.strip()
    git("init", "-q", "-b", "main")
    fault, words = R.randint(22, 48), ["Tidy names", "Add a comment", "Prepare the release", "Faster start", "Small fix", "Rounding clean up", "Better messages"]
    body = lambda i: f'''VERSION = {i}\nRATES = {{"food": 7, "book": 7, "other": 19}}\n\n\ndef gross(net, kind):\n    """Net cents to gross cents, halves are rounded up."""\n    rate = RATES.get(kind, RATES["other"])\n    return (net * (100 + rate) + {"50" if i < fault else "49"}) // 100\n\n\ndef label(kind):\n    return kind.title(){"" if i % 3 else ".strip()"}\n'''
    for i in range(1, 61):
        with open(os.path.join(repo, "tax.py"), "w", newline="\n") as f: f.write(body(i))
        with open(os.path.join(repo, "NOTES.md"), "a", newline="\n") as f: f.write(f"- {i}: {R.choice(words)}\n")
        git("add", "-A"); git("commit", "-q", "-m", R.choice(words), GIT_AUTHOR_DATE=f"2026-0{1 + i // 10}-{1 + i % 27:02d}T10:00:00Z", GIT_COMMITTER_DATE=f"2026-0{1 + i // 10}-{1 + i % 27:02d}T10:00:00Z")
        if i == fault: want["commit"] = git("rev-parse", "HEAD")
    want["good"] = good
    say.update({6: "Requests of the health check, which name ShopBot as their browser, are never part of a statistic. A path is counted without what follows the question mark.",
        12: "A percentile is the smallest value that at least this share of all values does not exceed. Nothing is interpolated. Every time is given in UTC.",
        19: "Turnover counts only orders with the status paid. A customer without a country belongs to the country unknown.",
        25: "In our formulas ^ is the power and works from right to left, and it binds stronger than a minus sign in front, so -2^2 is -4 and 2^-1 is 0.5. Then come * / and %, then + and -. % is the remainder and has the sign of the divisor. min, max and abs are functions and take any number of values, abs only one. Names of values are letters, digits and _. Everything that is not a formula raises ValueError, also a division by zero and an unknown name.",
        32: "Our services answer in JSON. A wrong body gets status 400, something that does not exist gets 404, a conflict gets 409, and every error has the form {\"error\": \"text\"}. Something new gets 201. Services keep working after a wrong request.",
        40: "Two bookings of a room clash when they share any moment. A booking may start in the same minute in which another one ends."})


{"math": math_job, "physics": physics_job, "engineering": engineering_job, "code": code_job}[KIND]()


def plain(o):
    if isinstance(o, np.generic): return o.item()
    return str(o)


print(json.dumps({"say": say, "want": want}, default=plain))
