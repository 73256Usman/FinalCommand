"""Functional smoke checks for bundled components, offline, test-created data only."""

from pathlib import Path
import sys
import tempfile
import os

root = Path(__file__).resolve().parent.parent
tmp = root / "data/temp"
tmp.mkdir(exist_ok=True, parents=True)
scratch = tempfile.TemporaryDirectory(prefix="modules-", dir=tmp)
original = Path.cwd()
os.chdir(scratch.name)
for k in "HOME USERPROFILE TEMP TMP LOCALAPPDATA APPDATA XDG_CONFIG_HOME XDG_CACHE_HOME MPLCONFIGDIR".split():
    os.environ[k] = scratch.name
for k in "OPENBLAS_NUM_THREADS OMP_NUM_THREADS POLARS_MAX_THREADS MKL_NUM_THREADS NUMEXPR_NUM_THREADS".split():
    os.environ[k] = "1"
os.environ["MPLBACKEND"] = "Agg"
os.environ["PROJ_NETWORK"] = "OFF"
os.environ["DO_NOT_TRACK"] = "1"
import fc_science


def block(name, args):
    if name in ("socket.connect", "socket.getaddrinfo", "socket.bind"):
        raise RuntimeError("No network in these tests")


sys.addaudithook(block)
import math, io, json
import numpy as np

done = []


def test(label, ok):
    if not ok:
        raise RuntimeError(label)
    done.append(label)
    print("PASS  " + label, flush=True)


def run():
    import networkx as nx

    g = nx.DiGraph([(0, 1), (1, 2)])
    test("NetworkX dependency order", list(nx.topological_sort(g)) == [0, 1, 2])
    from shapely.geometry import Polygon, Point

    test("Shapely triangle area", Polygon([(0, 0), (0, 4), (3, 0)]).area == 6)
    import simpy

    sim = simpy.Environment()
    sim.run(until=17)
    test("SimPy simulated clock", sim.now == 17)
    import xlsxwriter, openpyxl

    with xlsxwriter.Workbook("model.xlsx") as b:
        s = b.add_worksheet()
        s.write_number(0, 0, 14)
        s.write_formula(0, 1, "=A1*3", None, 42)
    v = openpyxl.load_workbook("model.xlsx", data_only=True)
    test("XlsxWriter workbook reopened with supplied cache", v.active["B1"].value == 42)
    v.close()
    from pptx import Presentation

    deck = Presentation()
    deck.slides.add_slide(deck.slide_layouts[0]).shapes.title.text = "Test title"
    deck.save("qa.pptx")
    test(
        "PowerPoint title survives round trip",
        Presentation("qa.pptx").slides[0].shapes.title.text == "Test title",
    )
    import control

    test(
        "Control system steady-state gain",
        abs(control.dcgain(control.tf([2], [1, 4])) - 0.5) < 1e-9,
    )
    from sklearn.linear_model import LinearRegression

    reg = LinearRegression().fit([[0], [1], [2]], [1, 3, 5])
    test("Scikit-learn held-out regression", abs(reg.predict([[3]])[0] - 7) < 1e-9)
    import statsmodels.api as sm

    fit = sm.OLS([1, 3, 5], sm.add_constant(np.arange(3))).fit()
    test("Statsmodels known slope and intercept", np.allclose(fit.params, [1, 2]))
    import polars as pl
    import pyarrow.parquet as pq

    df = pl.DataFrame({"v": [4, 8, 11]})
    pq.write_table(df.to_arrow(), "example.parquet")
    test(
        "Polars and Arrow round trip",
        pl.read_parquet("example.parquet")["v"].sum() == 23,
    )
    from astropy import units as u

    test("Astropy distance conversion", abs((2 * u.km).to_value(u.m) - 2000) < 1e-9)
    from beancount import loader

    src = '2000-01-01 open Assets:Cash USD\n2000-01-01 open Equity:Opening USD\n2000-01-02 * "Fixture"\n  Assets:Cash  3 USD\n  Equity:Opening  -3 USD\n'
    entries, errors, _ = loader.load_string(src)
    test("Beancount balanced journal", len(entries) == 3 and not errors)
    test(
        "Beancount detects changed credit",
        len(loader.load_string(src.replace("-3 USD", "-4 USD"))[1]) > 0,
    )
    import QuantLib as ql

    test(
        "QuantLib periodic discount factor",
        abs(
            ql.InterestRate(
                0.1, ql.Actual365Fixed(), ql.Compounded, ql.Annual
            ).discountFactor(1.0)
            - 1 / 1.1
        )
        < 1e-9,
    )
    import xlrd

    try:
        xlrd.open_workbook("model.xlsx")
    except xlrd.biffh.XLRDError:
        test("xlrd rejects incompatible XLSX", True)
    else:
        raise ValueError("Expected legacy format check")
    import skrf

    test(
        "scikit-rf frequency units",
        np.allclose(skrf.Frequency(1, 2, 2, "ghz").f, [1e9, 2e9]),
    )
    import qutip

    test("QuTiP state normalization", abs(qutip.basis(2, 1).norm() - 1) < 1e-9)
    import highspy, pulp

    model = pulp.LpProblem("limits", pulp.LpMaximize)
    x = model.add_variable("x", lowBound=0)
    model += x
    model += x <= 7
    result = model.solve(pulp.HiGHS(msg=False, threads=1))
    test(
        "HiGHS and PuLP bounded optimum",
        result.has_solution
        and result.status.name == "Optimal"
        and abs(x.value() - 7) < 1e-9,
    )
    from CoolProp.CoolProp import PropsSI

    test(
        "CoolProp water fixture",
        990 < PropsSI("D", "P", 101325, "T", 293.15, "Water") < 1005,
    )
    import geopandas as gp

    loc = (
        gp.GeoSeries([Point(2, 1)], crs="EPSG:4326")
        .to_crs("EPSG:3857")
        .to_crs("EPSG:4326")
    )
    test("GeoPandas and PROJ reference systems", abs(loc.x.iloc[0] - 2) < 1e-8)
    import ofxtools
    from ofxtools.Types import DateTime

    test("OFX timestamp", DateTime().convert("20261013160000").day == 13)
    from bs4 import BeautifulSoup
    from markdownify import markdownify
    from readability import Document
    from selectolax.lexbor import LexborHTMLParser
    from html2text import html2text

    html = "<html><head><title>Small Test Article</title></head><body><article><h1>Evidence</h1><p>This sentence provides enough material for the following test of the document extractors.</p></article></body></html>"
    test(
        "BeautifulSoup title",
        BeautifulSoup(html, "html.parser").title.text == "Small Test Article",
    )
    test(
        "Selectolax Lexbor title",
        LexborHTMLParser(html).css_first("title").text() == "Small Test Article",
    )
    test("Readability article", "enough material" in Document(html).summary())
    test(
        "Markdownify and html2text heading",
        all("Evidence" in m(html) for m in (markdownify, html2text)),
    )
    from deepdiff import DeepDiff

    test(
        "DeepDiff changed value",
        bool(DeepDiff({"a": 30}, {"a": 7}).get("values_changed")),
    )
    from warcio.warcwriter import WARCWriter
    from warcio.archiveiterator import ArchiveIterator

    store = io.BytesIO()
    w = WARCWriter(store, gzip=True)
    w.write_record(
        w.create_warc_record(
            "https://example.org/", "resource", payload=io.BytesIO(b"test")
        )
    )
    store.seek(0)
    test(
        "Gzipped WARC round trip",
        next(iter(ArchiveIterator(store))).content_stream().read() == b"test",
    )
    import sqlite_vec

    test("SQLite vector encoding", len(sqlite_vec.serialize_float32([1.0, 0, 2])) == 12)
    from fpdf import FPDF
    import pdfplumber

    doc = FPDF()
    doc.add_page()
    doc.set_font("helvetica", size=11)
    doc.cell(text="RESEARCH 41")
    pdf = bytes(doc.output())
    with pdfplumber.open(io.BytesIO(pdf)) as f:
        test("PDF text read-back", f.pages[0].extract_text() == "RESEARCH 41")
    from pyalex import Works

    test(
        "OpenAlex query built without contacting the service",
        Works().search("local data") is not None,
    )
    import bibtexparser

    test(
        "BibTeX parser",
        bibtexparser.parse_string("@article{ref,title={Sample},year={2024}}")
        .entries[0]
        .key
        == "ref",
    )
    import requests

    test(
        "Requests URL encoding without network",
        requests.Request("GET", "https://example.org", params={"q": "one two"})
        .prepare()
        .url.endswith("q=one+two"),
    )
    import feedparser

    feed = feedparser.parse(
        b"<rss version='2.0'><channel><title>RSS</title><item><title>Update</title></item></channel></rss>"
    )
    test("RSS feed extraction", feed.entries[0].title == "Update")
    print(len(done), "offline module checks passed.")


try:
    run()
finally:
    os.chdir(original)
    scratch.cleanup()
