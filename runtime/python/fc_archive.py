"""Opt-in, project-scoped source archive. Clean public text, fixed queries, no network."""

import datetime
import hashlib
import json
import sqlite3
import sys
import re
from pathlib import Path


def normalize(s):
    return re.sub(
        r"\s+", " ", re.sub(r"[\x00-\x1f\u202a-\u202e\u2066-\u2069]", " ", s)
    ).strip()


def body(r):
    if r["kind"] in ("text/html", "application/xhtml+xml"):
        from fc_science import SCIENCE
        import trafilatura
        from selectolax.lexbor import LexborHTMLParser

        html = r["html"]
        doc = LexborHTMLParser(html)
        node = doc.css_first("title")
        title = normalize(node.text() if node else "")[:145]
        for n in doc.css(
            "script,style,noscript,svg,nav,aside,footer,form,template,iframe"
        ):
            n.decompose()
        extracted = trafilatura.extract(
            doc.html,
            output_format="txt",
            include_links=False,
            include_images=False,
            include_comments=False,
            include_tables=True,
            favor_precision=True,
            with_metadata=False,
        )
        if not extracted:
            main = doc.css_first("article") or doc.css_first("main") or doc.body
            extracted = main.text(separator="\n") if main else ""
    else:
        extracted = r["html"]
        title = r["final"].split("/")[2]
    lines = [normalize(v) for v in extracted.splitlines() if normalize(v)]
    return title or "Saved article", "\n".join(lines)


def run(r):
    p = Path(r["file"])
    if (
        not p.is_absolute()
        or p.name != "references.sqlite"
        or p.parent.name != "storages"
        or p.is_symlink()
    ):
        raise ValueError
    user = r["key"]
    act = r["action"]
    db = sqlite3.connect(str(p), timeout=3)
    try:
        db.execute("PRAGMA trusted_schema=OFF")
        db.execute("PRAGMA temp_store=MEMORY")
        db.execute("PRAGMA secure_delete=ON")
        db.execute("PRAGMA max_page_count=28000")
        if act == "save":
            name, value = body(r)
            if len(value) < 32:
                return {
                    "error": "This page has too little public text. Try a reviewed browser preview for interactive content."
                }
            if len(value) > 180000:
                return {
                    "error": "This article is too long for the archive. Choose a shorter page."
                }
            digest = hashlib.sha256(value.encode()).hexdigest()
            now = datetime.datetime.now(datetime.timezone.utc).isoformat(
                timespec="seconds"
            )
            db.execute("BEGIN IMMEDIATE")
            db.execute("""CREATE TABLE IF NOT EXISTS pages(
              id INTEGER PRIMARY KEY, project TEXT, origin TEXT, url TEXT, title TEXT, sha TEXT, seen TEXT, changed TEXT,
              UNIQUE(project,origin))""")
            db.execute(
                "CREATE VIRTUAL TABLE IF NOT EXISTS docs USING fts5(content,tokenize='unicode61')"
            )
            item = db.execute(
                "SELECT id,sha,changed,url FROM pages WHERE project=? AND origin=?",
                (user, r["url"]),
            ).fetchone()
            if not item:
                if (
                    db.execute(
                        "SELECT count(*) FROM pages WHERE project=?", (user,)
                    ).fetchone()[0]
                    >= 120
                ):
                    return {
                        "error": "The project already has 120 sources. Remove an old page before adding another."
                    }
                key = db.execute(
                    "INSERT INTO pages(project,origin,url,title,sha,seen,changed) values(?,?,?,?,?,?,?)",
                    (user, r["url"], r["final"], name, digest, now, now),
                ).lastrowid
                db.execute("INSERT INTO docs(rowid,content) VALUES(?,?)", (key, value))
                change = "Saved"
            else:
                key, old, stamp, location = item
                change = "No change in extracted text"
                if digest != old:
                    before = db.execute(
                        "select content from docs where rowid=?", (key,)
                    ).fetchone()[0]
                    aa, bb = set(before.splitlines()), set(value.splitlines())
                    added = sorted(bb - aa)
                    change = f"Text changed · {len(added)} new lines · {len(aa - bb)} removed"
                    if added:
                        change += "\nNew excerpt · " + added[0][:180]
                    db.execute("UPDATE docs SET content=? WHERE rowid=?", (value, key))
                    stamp = now
                if location != r["final"]:
                    change += "\nThe final address changed."
                db.execute(
                    "UPDATE pages SET url=?,title=?,sha=?,seen=?,changed=? WHERE id=?",
                    (r["final"], name, digest, now, stamp, key),
                )
            db.commit()
            return {
                "text": f"{change}\n{name}\n{r['final']}\nChecked {now} · {len(value):,} characters\nText SHA-256 · {digest}"
            }
        if not db.execute("select 1 from sqlite_master where name='pages'").fetchone():
            return {"exists": False, "text": "No pages saved."}
        if act == "exists":
            return {
                "exists": bool(
                    db.execute(
                        "SELECT id FROM pages WHERE project=? AND origin=?",
                        (user, r["url"]),
                    ).fetchone()
                )
            }
        if act == "remove_reference":
            db.execute("BEGIN IMMEDIATE")
            row = db.execute(
                "SELECT id FROM pages WHERE project=? AND origin=?", (user, r["url"])
            ).fetchone()
            if row is None:
                return {"text": "This address is not in the project archive."}
            db.execute("DELETE FROM docs WHERE rowid=?", row)
            db.execute("DELETE FROM pages WHERE id=?", row)
            db.commit()
            return {"text": "Removed the saved page from this project."}
        if act == "list_references":
            count = db.execute(
                "SELECT count(*) FROM pages WHERE project=?", (user,)
            ).fetchone()[0]
            rows = db.execute(
                "SELECT title,origin,seen FROM pages WHERE project=? ORDER BY seen DESC,id DESC LIMIT 8",
                (user,),
            )
            return {
                "text": f"{count} saved sources · up to eight most recent\n"
                + "\n\n".join(" · ".join(x) for x in rows)
            }
        if act == "find_reference":
            q = '"' + r["query"].replace('"', '""') + '"'
            rows = db.execute(
                """SELECT title,url,seen,sha,snippet(docs,0,'[',']','…',36) FROM docs
                JOIN pages p ON p.id=docs.rowid WHERE project=? AND docs MATCH ? ORDER BY bm25(docs),p.id DESC LIMIT 5""",
                (user, q),
            )
            results = [
                f"{title}\n{url}\nChecked {seen} · text ID {sha[:14]}\n{normalize(quote)[:450]}"
                for title, url, seen, sha, quote in rows
            ]
            return {
                "text": "\n\n".join(results)
                or "No matching archived text in this project."
            }
        raise ValueError
    finally:
        db.close()


if __name__ == "__main__":
    try:
        print(
            json.dumps(
                run(json.loads(sys.stdin.buffer.read(9500000))), ensure_ascii=True
            )
        )
    except Exception:
        print(
            json.dumps(
                {
                    "error": "Unable to verify the source archive. Check storage space and source format."
                }
            )
        )
