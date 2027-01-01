"""Steps that can hurt somebody when one of them is wrong: first aid, electricity, gas, a car on a jack. See "danger" in app/need.cjs.
They come only from somebody who answers for them, and the best page is read at once. What anybody can write, such as a forum or a video, is left
out, also from the list of results. The model of the setup took "in neutral, parking brake off" for a car on a jack from such a page."""
from __future__ import annotations

import re
import time
import urllib.parse

# Endings that not everybody gets: authorities, universities, health services.
OFFICIAL = re.compile(r"(?:^|\.)(?:gov|mil|edu|int|(?:gov|govt|gob|gouv|gv|ac|edu|nhs|police|mil)\.[a-z]{2}|state\.[a-z]{2}\.us)$")
# Hospitals and first aid, vets, fire and electricity, cars and their parts, tools and appliances, gas and power companies, canning.
KNOWN = set("""
mayoclinic.org mayoclinichealthsystem.org clevelandclinic.org hopkinsmedicine.org massgeneralbrigham.org nyp.org michiganmedicine.org cedars-sinai.org
uclahealth.org ucihealth.org ufhealth.org ummhealth.org unitypoint.org stlouischildrens.org childrenscolorado.org nationwidechildrens.org nemours.org
kidshealth.org healthychildren.org stjude.org nationaljewish.org barrowneuro.org adventhealth.com peacehealth.org kaiserpermanente.org webmd.com healthline.com
verywellhealth.com medicalnewstoday.com merckmanuals.com msdmanuals.com redcross.org redcross.org.uk redcross.ca sja.org.uk sja.ca stjohn.org.au stjohnwa.com.au
stjohn.org.nz nhsinform.scot hse.ie rch.org.au canada.ca alberta.ca heart.org stroke.org poison.org poisonhelp.org epilepsy.com epilepsysociety.org.uk
foodallergy.org epipen.com tylenol.com ameriburn.org aad.org acog.org
aspca.org avma.org akc.org petmd.com vcahospitals.com merckvetmanual.com petpoisonhelpline.com bluecross.org.uk pdsa.org.uk rspca.org.uk
nfpa.org esfi.org firerescue1.com firstalert.com kidde.com electricalsafetyfirst.org.uk leviton.com lutron.com eaton.com clorox.com
aaa.com theaa.com rac.co.uk consumerreports.org caranddriver.com kbb.com edmunds.com geico.com autozone.com oreillyauto.com napaonline.com advanceautoparts.com
pepboys.com firestonecompleteautocare.com interstatebatteries.com crcindustries.com bridgestonetire.com michelin.com toyota.com ford.com honda.com
homedepot.com lowes.com acehardware.com thisoldhouse.com familyhandyman.com bobvila.com popularmechanics.com howstuffworks.com nationwide.com diy.com
screwfix.com dummies.com thespruce.com hgtv.com gelighting.com hunterfan.com stihl.com stihlusa.com husqvarna.com oregonproducts.com whirlpool.com geappliances.com hotwater.com bradfordwhite.com rheem.com
lennox.com worcester-bosch.co.uk
propane.com nationalgrid.com nationalgridus.com pseg.com socalgas.com sce.com pge.com fpl.com coned.com peoples-gas.com centerpointenergy.com spireenergy.com
washingtongas.com blackhillsenergy.com constellation.com enbridgegas.com firstenergycorp.com edfenergy.com
ballmasonjars.com almanac.com
""".split())
# On the same sites, but written by anybody, or a study that tells how much people know about first aid.
ANYBODY = re.compile(r"^(?:pmc|pubmed)\.|/pmc/|^(?:community|forums?|answers|boards?|discuss(?:ions)?|groups?)\.|/(?:community|forums?|answers|boards|threads?|reviews?|questions?|q-?and-?a|discussions?)(?:/|$)", re.I)
# What a step begins with, also behind "If it still burns," or "Step 3:".
DO = ("adjust align allow apply ask attach avoid begin bring call catch check clean clear close connect continue cool cover cut dial disconnect do don't drain drive dry engage "
      "evacuate feel fill find fit follow get give go grab hold insert install keep kneel lean leave let lift light line listen locate loosen look lower make mark measure move never "
      "open park perform pinch place position pour press pull pump push put raise release remove repeat replace rest rinse run screw seal secure seek set sit slide soak spray stand "
      "start stay stop strip support swing switch take test thread tie tighten tilt tip touch transport treat try turn twist unplug unscrew use wait wash watch wear wipe wrap")
ITEM = re.compile(r"[-•*–]\s|\(?\d{1,2}[.):]\s|step \d", re.I)
STEP = re.compile(r"(?:[-•*–]\s*|\(?\d{1,2}[.):]\s*)?(?:step \d+\W*)?(?:(?:first|then|next|finally|now|once|if|when|while|before|after|to|with|using|as soon as|gently|carefully|slowly|"
                  r"quickly|immediately|always|firmly)\b(?:[^,.:]{0,90},)?\s*)?(?:please |you should |you must )?(?:" + DO.replace(" ", "|") + r")\b", re.I)
HOW = re.compile(r"\bhow (?:do|can|should|would|to)\b|\bwhat (?:do|should|can) (?:i|we|you) do\b", re.I)
COMMON = {"what", "some", "someb", "when", "with", "that", "this", "does", "have", "your", "from", "shoul", "could", "would", "somet", "emerg", "there", "about"}
# So many letters of a page are handed on. With all of it the answer would come later, and most of a long page is about something else.
ROOM = 8000
# And so many more for the tables below the last step. "Process it as Table 1 says" without Table 1 is a number out of the model's own mind.
TABLES = 3000


def answers(url: str) -> bool:
    """Does somebody answer for what stands on this page?"""
    at = urllib.parse.urlparse(url)
    host = (at.hostname or "").lower()
    names = host.split(".")
    return bool(OFFICIAL.search(host) or any(".".join(names[i:]) in KNOWN for i in range(len(names) - 1))) and not ANYBODY.search(f"{host}{at.path}") and not ANYBODY.search(at.path)


NOTHING = "No page of somebody who answers for these steps could be read. "
NO_STEP = "Say that you could not check them, and whom to ask. Give no step from your own mind that could hurt somebody."
# Who needs help now is not left without any. The first aid that everybody learns is better than nothing, also without the internet.
HURRY = ("Behind the call to emergency services give only the few steps of first aid that everybody learns, with what to do with the hands and how often. "
         "Then say that they come from memory and could not be checked.")
ABROAD = "This page is from another country. Do not name its emergency number, say: your local emergency number."
OTHERS = ("This page is not written by somebody who answers for such steps. Search with web_search: it finds only pages of people who do. "
          "If none shows the steps, say that you could not check them, and whom to ask.")


# A search can find nothing but shops that refuse the app, as it was for a wall outlet and a car on a jack. The same question with the names of two who
# answer for such steps finds their pages: the right one for 10 of 10 jobs in a house.
NAMES = ((re.compile(r"\b(?:cars?|trucks?|vehicles?|suv|tires?|brakes?|engine|coolant|jump[- ]?start\w*)\b", re.I), "AAA, Car and Driver"),
         (re.compile(r"\b(?:emergency|treat|burns?|burnt|burned|wounds?|bites?|bitten|stings?|stung|fever|doses?|medicines?|pills?|pain\w*|bleeding|nosebleed|poison\w*|swallow\w*|"
                     r"breath\w*|injur\w*|sprain\w*|fractur\w*|allerg\w*|baby|child\w*|kids?|pregnan\w*)\b", re.I), "Mayo Clinic, Red Cross"),
         (re.compile(""), "dummies, This Old House"))


def abroad(url: str, country: str) -> bool:
    """A page of another country names another number for help."""
    end = (urllib.parse.urlparse(url).hostname or "").lower().rsplit(".", 1)[-1]
    land = {"uk": "GB", "scot": "GB", "gov": "US", "mil": "US", "edu": "US"}.get(end, end.upper() if len(end) == 2 else "")
    return bool(country and land and land != country)


def _words(text: str) -> set:
    return {w[:5] for w in re.findall(r"[a-z]{4,}", text.lower())} - COMMON


def _sentences(text: str) -> list:
    return [s for line in text.splitlines() for s in re.split(r"(?<=[.!?])\s+", line)]


def helps(text: str, asked: str) -> bool:
    """Steps stand there, or for "Can I mix ...?" sentences about just that. A list of videos and "our site is undergoing maintenance" are no help."""
    said, about = _sentences(text), _words(asked)
    return sum(1 for s in said if STEP.match(s)) >= 3 or (not HOW.search(asked) and sum(1 for s in said if len(s) > 60 and len(_words(s) & about) >= min(2, len(about))) >= 2)


def _row(line: str) -> bool:
    """Of a table, and not of a page that is laid out as one: there a cell holds a whole text."""
    return line.startswith("|") and max(len(c) for c in line.split("|")) <= 120


def part(text: str, asked: str, room: int = ROOM) -> str:
    """The part of a page with the most steps in it, behind the first lines. On a page about choking they stood below causes and signs."""
    lines = [s for s in (x.strip() for x in text.replace("’", "'").splitlines()) if s]
    if sum(len(s) + 1 for s in lines) <= room:
        return "\n".join(lines)
    about = _words(asked)

    def worth(line: str) -> float:
        steps = sum(1 for s in _sentences(line) if STEP.match(s))
        return steps * (1.5 if ITEM.match(line) else 1) + 0.4 * min(2, len(_words(line) & about))

    head = []
    for s in lines[:4]:
        if sum(len(x) + 1 for x in head) + len(s) > 500:
            break
        head.append(s)
    room -= sum(len(x) + 1 for x in head) + 12
    points = [worth(s) for s in lines]
    best, first, total, size = (-1.0, 0, 0), 0, 0.0, 0
    for last, s in enumerate(lines):
        total += points[last]
        size += len(s) + 1
        while size > room and first < last:
            total -= points[first]
            size -= len(lines[first]) + 1
            first += 1
        if total > best[0] + 1e-9:
            best = (total, first, last + 1)
    _, first, end = best
    # Of two tables for two kinds of canners, a page lost the second one here, and another page lost both. Between two of them stand a name and a word about a star.
    row, more = [*map(_row, lines), False, False, False], 0
    while any(row[end:end + 3]):
        stop = row.index(False, row.index(True, end))
        more += sum(len(s) + 1 for s in lines[end:stop])
        if more > TABLES:
            # Half a table is worse than none.
            while row[end - 1] and row[end]:
                end -= 1
            break
        end = stop
    # Room that is left goes to the lines above, which say what the steps are for.
    size = sum(len(s) + 1 for s in lines[first:end])
    while first and size + len(lines[first - 1]) + 1 <= room:
        first -= 1
        size += len(lines[first]) + 1
    while first < end and row[first] and row[first - 1]:
        first += 1
    rest = ["[...]"] if end < len(lines) else []
    return "\n".join(lines[:end] + rest if first <= len(head) else head + ["[...]"] + lines[first:end] + rest)[:ROOM + 500 + TABLES]


def look(query: str, country: str, search, read, alarm: bool = False) -> dict:
    """search(query, limit, second) and read({"url": ...}) are those of fc_pro.py."""
    from concurrent.futures import ThreadPoolExecutor, wait
    seen, found, shut, about, begun = [], {}, set(), _words(query), time.time()
    names = next(n for words, n in NAMES if words.search(query)) if country in ("", "US", "CA") else ""
    for asked, second in ((query, False), *(((f"{query} {names}", False),) if names else ()), (query, True)):
        # Nobody waits for one more search behind pages that were slow, or for three of them without the internet.
        if found and (not found.get("results") or time.time() - begun > 8):
            break
        got = search(asked, 12, second)
        found = found or got
        fresh = [r for r in got.get("results") or [] if answers(r["url"]) and r["url"] not in [x["url"] for x in seen]]
        # Those of this country first, else in the order of the search. With the names in it, a page about just this may stand below one about something near it.
        fresh.sort(key=lambda r: (abroad(r["url"], country), -len(_words(r["title"]) & about) if asked != query else 0))
        seen += fresh
        best = fresh[:3]
        jobs = [ThreadPoolExecutor(1).submit(read, {"url": r["url"]}) for r in best]
        start = time.time()
        # The first one gets two seconds. After that the next one that is there is as good.
        for patience in (2, 6):
            for r, job in zip(best, jobs):
                wait([job], timeout=max(0, start + patience - time.time()))
                page = job.result() if job.done() and not job.exception() else {}
                text = part(str(page.get("text") or ""), query)
                if page.get("status") == 200 and helps(text, query):
                    more = [{"title": x["title"], "url": x["url"]} for x in seen if x is not r and x["url"] not in shut][:4]
                    # The page stands last. With the list of links behind it the model went to open one of them, and it was this page again.
                    return {"query": query, "provider": found.get("provider"), "count": len(more) + 1, "results": [{"title": r["title"], "url": r["url"]}, *more],
                            **({"note": ABROAD} if abroad(r["url"], country) else {}), "opened_page": {"title": page.get("title") or r["title"], "url": r["url"], "text": text}}
        # The model opened a page once more that had just refused the app, and whoever listened waited three seconds for nothing.
        shut |= {r["url"] for r, job in zip(best, jobs) if not job.done() or job.exception() or job.result().get("status") != 200}
    left = [r for r in seen if r["url"] not in shut][:6]
    return {"query": query, "provider": found.get("provider"), "count": len(left), "results": left, "error": NOTHING + (HURRY if alarm else NO_STEP)}
