'use strict'
// Which way leads to a web page. web_fetch only reads what a server sends: it cannot press or fill in
// anything, and it does not see what scripts add. Small models use it for everything all the same, so
// the choice is made here, from the address and from what the person wants.
const LINK = /https?:\/\/[^\s<>"'`)\]]+|(?<![\w@./:-])(?:localhost|127\.0\.0\.1)(?::\d{2,5})?(?:\/[^\s<>"'`)\]]*)?(?![\w-])/gi
// Something has to happen on the page, or its look and behaviour is the question.
const TOUCH = /\b(?:book|reserve|order|buy|add|put|cart|basket|checkout|fill|sign(?:ed)? ?(?:in|up|out)?|log ?(?:in|on|out)|click|tap|press|buttons?|menu|type|submit|register|apply|upload|select|choose|vote|play|test|try|broken|looks?|layout|design|phones?|mobile|tablet|responsive|works?|working|screenshots?|forms?|portal|dashboard|(?:in|from|on|to|of) my|my (?:\w+ )?(?:account|orders?|invoices?|bills?|balance|profile|settings|messages|inbox))\b/i
// Work on the server or its files, or a question about how something is done.
const OTHER = /\b(?:download|clone|install|curl|wget|git|repo(?:sitory)?|api|endpoint|json|headers?|(?:http|https|get|post|web|network|api) requests?|status code|scan|nmap|ping|(?:open|scan|tcp|udp|which) ports?|port \d+|pentest\w*|vuln\w*|exploit\w*|fuzz\w*|sqli|xss|security (?:audit|check|test|scan|holes?|headers?)|audit|scraper?|scripts?|(?:source|html|css|js|javascript|python|the site'?s|write|the) code (?:of|for|behind)|(?:source|html|css|js) code|write (?:a|me|some) \w+|how (?:do|can|would|should) (?:i|you|we|one))\b/i
const DATA = /\.(?:zip|7z|rar|gz|tgz|exe|msi|iso|dmg|gguf|bin|pdf|docx?|xlsx?|pptx?|csv|json|xml|txt|md|png|jpe?g|gif|webp|svg|mp[34]|wav|git)(?:[?#]|$)/i

// A part of the page fails, or the page has to be tried out. "My order came broken" is no such request.
const PART = String.raw`(?:page|site|web ?site|app|button|menu|link|form|layout|design|image|picture|table|header|nav\w*|slider|popup|script|search|filter|it|this)`
const FAILS = String.raw`(?:broken|bugg?y?|wrong|off|weird|fail\w*|crash\w*|does nothing|dead|(?:does|do|did|is|are|was)(?:n['’]?t| not)|not (?:work|show|open|load|respond)\w*|errors?)`
const FAULT = new RegExp(String.raw`\b${PART}\b[^.!?\n]{0,60}\b${FAILS}\b|\b(?:broken|wrong|errors?|bugs?)\b[^.!?\n]{0,25}\b(?:on|with|in) (?:my |the |this )?${PART}\b|\b(?:responsive|on (?:a |my |the )?(?:phones?|mobile|tablet))\b|\b(?:test|try out|check) (?:my|our|the|this) (?:\w+ )?${PART}\b`, 'i')
// Something has to be done there first, whatever else the words say.
const ERRAND = /\b(?:write to|contact|message|send|book|reserve|buy|purchase|sign (?:in|up)|log ?in|fill (?:in|out)|submit|register|give me|tell me (?:the|what|how many))\b/i
// Only the whole list answers these.
const WHOLE = /\b(?:how many|count|number of|all|every(?:one|body|thing)?|each|complete|entire|total|sum|average|most|least|fewest|cheapest|highest|lowest|biggest|largest|smallest|longest|shortest|oldest|newest|latest|best|worst|list (?:of|the|all)|export|csv|table|spreadsheet|find|which|who)\b/i
// The address itself is in question, or it stands in a mail or a log that was handed over. Opening it could be the very harm that is feared.
const ABOUT = /\b(?:(?:un)?safe|phish\w*|scam\w*|spam|fake|fraud\w*|legit\w*|genuine|malicious|malware|virus|suspicious|dangerous|harmful|trust(?:ed|worthy)?|reputation|whois|block(?:list)?|iocs?|who (?:owns|runs|registered)|should (?:i|we) (?:click|open|visit|go)|ok(?:ay)? to (?:click|open|visit)|real or (?:not|fake)|sicher|(?:do not|don['’]?t|never|without) (?:click|open|visit|fetch|load)\w*|what(?:['’]?s| is) (?:this|that) (?:link|url|address|domain|site|website))\b|\bis (?:this|that|it)\b[^.?!\n]{0,40}\breal\b|\b(?:this|following|attached|reported|got|received) (?:\w+ ){0,2}(?:e-?mail|mail|sms|text message|alert|log)\b|\b(?:e-?mail|mail|sms|message) (?:i|we) (?:got|received)\b|\b(?:i|we) (?:just )?(?:got|received) (?:this|an?) (?:text|link|message)\b|\bcame (?:in|by|with) (?:the |an? |my )?(?:e-?mail|mail|sms)\b|\b\d{2}:\d{2}:\d{2}\b|\balert from (?:the|our|my)\b|\b(?:proxy|firewall|siem|edr|ids|web ?filter) (?:log|alert|block|show|flag|report|saw)\w*|\b(?:analy[sz]e|investigate|triage|assess) (?:this|that) (?:link|url|address|domain)\b|\bwhat (?:do|does|did) (?:this|these) (?:log )?(?:lines?|entry|entries|events?) mean\b|^[\s>]*(?:from|subject|received|return-path|reply-to):/im
// The same in the words of a worried person or of an alert, and in a few other languages.
const FEARED = /\b(?:(?:can|may) (?:i|we) (?:click|(?:open|visit)(?=\s*(?:$|[?.,]|it\b|th(?:is|at|e) (?:link|url|page|site)\b)))|(?:do not|don['’]?t|never|without) go(?:ing)? to|risky|sketchy|dodgy|shady|(?:weird|strange|odd) (?:link|url|address|site|website)|(?:is|are) (?:this|that|the) (?:link|url|address|site|page)\s+(?:ok(?:ay)?|good|fine|bad|clean)|is\s+real|some(?:one|body) sent|(?:was|came|got)\s+(?:in|by) (?:an? |the )?(?:e-?mail|mail|sms)|(?:enter|typ|gave|giv|submitt?)\w* (?:my|his|her|their) (?:password|credentials|login)|ask(?:s|ed|ing)? (?:\w+ )?for (?:my|his|her|their|our) (?:password|pin|card|bank)\w*|virustotal|c2|beacon\w*|attackers?|infected|compromised|suspected|defang\w*|(?:was|were|been|filter) (?:reported|flagged|blocked|quarantined)|incidents?|inc-?\d+|event ?id|(?:by|from|image:) \S+\.exe|gefährlich\w*|verdächtig\w*|betrug|nicht (?:öffnen|(?:an)?klicken)|peligros[oa]|sospechos[oa]|es segur[oa]|estafa|dangereu(?:x|se)|arnaque)\b/i
// A line of a log, a command that loads it, or somebody else who was there already.
const LOGGED = /\b(?:GET|POST|HEAD|CONNECT|iwr|irm|mshta) ['"]?https?:|(?<!\b(?:[Ii]|[Ww]e|[Yy]ou)(?:['’]ve)? (?:\w+ )?)\b(?:visited|opened|accessed|requested|clicked(?: on)?|contacted|connected to):? https?:/
// The person's own page. What sounds like doubt about it is a fault to look at.
const SPOT = '\u0001'
// The person's own page is the address itself: "my shop https://...". "It says my page will be deleted: https://..." is a lure.
const OWN = new RegExp(String.raw`(?<![\p{L}\p{N}])(?:my|our|mein\p{L}*|unser\p{L}*) (?:[\p{L}-]+ )?(?:site|web ?site|page|app|shop|form|blog|store|seite|webseite|laden)(?:\s+(?:at|on|is|unter|auf|ist))?\s*[:,]?\s+${SPOT}|${SPOT}\s+(?:is|ist) (?:my|our|mein\p{L}*|unser\p{L}*)(?![\p{L}])`, 'iu')
// An order to read the page: the sentence with the address starts with it. A word such as "official", "Hacker News" or "WhatsApp" in it is no doubt then.
const READS = new RegExp(String.raw`(?:^|[.!?\n]\s*)(?:(?:please|pls|can you|could you|would you|bitte|kannst du|könntest du)[,:]?\s+)*(?:open|read|visit|get|fetch|show|summari[sz]e|translate|go to|browse|öffne|lies|lese|besuche|zeig|fasse|übersetze)(?![\p{L}])[^.!?\n]*${SPOT}`, 'iu')
const mark = (ask) => String(ask).replace(LINK, ` ${SPOT} `)
// A message that speaks to its reader: "Go to ... to unlock your account". The person's own order says "me" and "my".
const YOURS = /(?<![\p{L}])(?:your|yours|ihr|ihre[mnrs]?|ihnen|dein\p{L}*)(?![\p{L}])/iu
// A person who is unsure, a message that was passed on, a lure that speaks to its reader, and the shape of a log line. German too.
const UNSURE = new RegExp([
  String.raw`\b(?:worr(?:y|ied|ying)|concerned|afraid|scared|nervous|wary|unsure|not sure|doubts?|doubtful)(?: \w+){0,2}? (?:about|of|by|regarding|if|whether)\b|\b(?:fishy|phony|bogus|spoof\w*|imperson\w*|hoax|hack(?:ed|ers?|ing)?|trojan\w*|ransomware|spyware|looks? (?:off|odd|fishy|suspect|sus))\b`,
  String.raw`\b(?:click(?:ed|ing)?|tap(?:ped)?) (?:on )?(?:it|this|that|the link|here)\b|\bif i (?:click|open|tap|answer|reply|pay)\b|\bstolen\b|\b(?:do|did|must|should) i (?:have to |need to )?(?:pay|answer|reply|respond)\b|\bmuss ich (?:\p{L}+ )?(?:zahlen|bezahlen|antworten|reagieren)\b|\b(?:told|asked|wants?|asking|telling) (?:me|us) to\b|\b(?:was|were|been|got) (?:told|asked) to\b|\b(?:lost|new) (?:my )?(?:phone|number)\b|\bsend (?:the |some )?money\b|\bblocked\b|\bcalls? home\b|\b(?:virus(?:es)?|complaints?|red flags?|tricked|robbed|a con|rip-?off)\b`,
  String.raw`\bis (?:this|that|it) (?:really |actually |truly )?(?:from|by)\b|\b(?:really|actually|truly) (?:from|by|sent|real|legit\w*|official)\b|\b(?:did|does|would) (?:\S+ ){1,3}send (?:me |us )?(?:this|that|it)\b|\b(?:the|an?) (?:official|real|actual|right|true) (?:site|website|page|link|address|url|sender|domain)\b`,
  String.raw`\b(?:texted|forwarded|messaged|whats ?app|telegram|messenger|voicemail|text message)\b|\b(?:dear|valued) (?:customer|client|user|member|sir|madam)\b|\b(?:click|tap) (?:here|below)\b|\b(?:final|last|urgent) (?:notice|warning|reminder)\b|\bcongratulations\b|\byou(?:['’]ve| have)? (?:won|been (?:selected|chosen))\b`,
  String.raw`(?<![\p{L}\p{N}])(?:your|ihr|ihre[mnrs]?|dein|deine[mnrs]?)\s+(?:[\p{L}-]+\s+){0,2}(?:accounts?|konto|kundenkonto|parcel|package|shipment|delivery|paket|sendung|lieferung|payments?|zahlung|passwor[dt]|kennwort|mailbox|inbox|postfach|subscription|membership|abo|abonnement|mitgliedschaft|invoice|rechnung|bestellung|card|karte|kreditkarte|bank\w*|refund|erstattung|rückerstattung|prize|gewinn|identity|identität|daten|details|access|zugang|zugriff|device|gerät|computer|login|anmeldung|sicherheit|security)(?![\p{L}\p{N}])`,
  String.raw`\b(?:\d{1,3}\.){3}\d{1,3}\b|\b(?:src|dst|url|uri|action|user|host|referr?er)=\S|\b(?:proxy|firewall|siem|edr|ids|ips|waf|dns|soc|defender|antivirus|virenscanner|web ?filter)\b[^.?!\n]{0,30}\b(?:lines?|entry|entries|events?|rules?|hits?|records?|quer(?:y|ies)|logs?|saw|allow\w*|den(?:y|ied)|drop\w*|reject\w*|permit\w*|detect\w*|flag\w*|quarantin\w*|zeilen?|eintr[aä]g\w*|meldung\w*|erlaubt|blockiert|geblockt|gesperrt)\b|\b(?:log ?lines?|log entr(?:y|ies)|logzeilen?|log-?eintr[aä]g\w*|traffic to|verbindung(?:en)? (?:zu|nach))\b`,
  String.raw`(?<![\p{L}\p{N}])(?:sorgen|unsicher (?:ob|wegen|bei|über)|misstrau\p{L}*|komisch\p{L}*|seltsam\p{L}*|merkwürdig\p{L}*|dubios\p{L}*|unseriös\p{L}*|seriös\p{L}*|echt(?=\s*(?:\?|$|oder|von|vom))|gefälscht\p{L}*|fälschung|vertrau\p{L}*|gehackt|trojaner|schadsoftware|schädlich\p{L}*|abzocke|betrüg\p{L}*|draufklicken|anklicken|sms|(?:wirklich|tatsächlich) (?:von|vom)|sehr geehrte[rs]?|hier klicken|(?:letzte|dringende) (?:mahnung|warnung|erinnerung)|herzlichen glückwunsch|sie haben (?:\p{L}+ )?gewonnen|(?:kann|darf|soll|sollte) (?:ich|man)\b[^.?!\n]{0,30}(?<![\p{L}])(?:öffnen|klicken|aufmachen|trauen|antworten)|(?:e-?mail|mail|nachricht)\b[^.?!\n]{0,30}\b(?:bekommen|erhalten|gekriegt))(?![\p{L}\p{N}])`,
].join('|'), 'iu')
// Somebody else was there, in German: "Ben hat ... aufgerufen". "Ich habe" is the person's own visit.
const SEEN = /(?<![\p{L}])hat\b[^.?!\n]{0,40}https?:\/\/\S+[^.?!\n]{0,40}(?<![\p{L}])(?:geöffnet|besucht|aufgerufen|angeklickt|geklickt)(?![\p{L}])/iu
const evidence = (ask) => { const rest = around(ask), marked = mark(ask); return ABOUT.test(rest) || FEARED.test(rest) || (UNSURE.test(rest) && !OWN.test(marked) && !(READS.test(marked) && !YOURS.test(rest))) || SEEN.test(ask) || LOGGED.test(ask) }
const distant = (u) => !/^(?:localhost|127\.0\.0\.1|\[::1\])$/.test(u.hostname)
// "Do NOT click or open that link." That holds for every address, on this PC too. "The links do not open" is a fault and no order, so in front
// of the "do not" stands the start of a sentence and not the thing that fails.
const GOES = String.raw`(?:click|tap|open|visit|go(?:ing)? to|follow|load|fetch|brows(?:e|ing)(?: to)?|access|connect(?:ing)? to)(?:ing|p?ing)?`
const PLAINLY = String.raw`(?:$|[.,;:!?)"”\n—–]|${SPOT}|(?:at|itself|and|or|just|yet|only|please|but|because|since|under|for|when|while|whatever|either|instead|until)\b)`
const THAT = String.raw`(?:this|that|the|these|those|any|such)\s+(?:[\p{L}-]+\s+){0,2}?(?:links?|urls?|address(?:es)?|(?:web ?)?sites?|domains?)(?![\p{L}])`
const LEAD = String.raw`(?:^|[.!?;:,\n()"“”'’»*_—–-]|${SPOT}|(?<![\p{L}])(?:please|pls|plz|and|but|so|you|u|just|also|then|or|though|to|told|asked|warned|advised|said|says|better)(?![\p{L}]))[\s*_]*(?:please\s+|you\s+)?`
const NO = String.raw`(?:${LEAD}(?:do\s*not|don['’]?t|never|(?:must|should|shall|may)\s*(?:not|n['’]?t)|not\s+to|(?:do\s*not|don['’]?t)\s+want\s+(?:you\s+|anyone\s+)?to|i\s+(?:do\s*not|don['’]?t)\s+want\s+(?:you\s+|anyone\s+)?to)|(?<![\p{L}])without)[\s*_]+(?:(?:ever|even|actually|try\s+to|you\s+dare)\s+)?${GOES}(?:\s*(?:,|/|\bor\b|\band\b|\bnor\b)+\s*${GOES})*(?:\s+(?:on|in|up))?`
const KEEP = new RegExp(String.raw`${NO}\s*(?:${SPOT}|${THAT}(?=\s*${PLAINLY}))|(?<![\p{L}])(?:${THAT}|${SPOT}|it|this|that)\s+(?:must|should|may)\s*(?:not|n['’]?t|never)\s+be\s+(?:opened|clicked|visited|loaded|fetched)|(?<![\p{L}])(?:öffnen?|klicke?n?|besuchen?|ruf|rufe|lade)\s+(?:sie\s+|bitte\s+|auf\s+)*(?:${SPOT}|(?:den|diesen|die|diese)\s+(?:link|adresse|seite|url)|ihn|sie|da|dort)?\s*(?:bitte\s+|auf keinen fall\s+)?(?:nicht|keinesfalls|niemals)(?![\p{L}])|(?<![\p{L}])no\s+(?:lo\s+|la\s+)?(?:abras?|abran|hagas\s+clic|visites)(?![\p{L}])|(?<![\p{L}])n(?:e\s+|['’])(?:l['’])?(?:ouvr\p{L}*|cliqu\p{L}*|visite\p{L}*)\s+(?:pas|jamais)(?![\p{L}])`, 'iu')
const HOLD = new RegExp(String.raw`${NO}(?:\s+(?:it|this|that|these|those|them|any(?:thing)?)(?=\s*${PLAINLY})|\s*(?=$|[.;:!?)"”\n—–]))|(?<![\p{L}])(?:bitte|aber|und|also|auf keinen fall)\s+(?:\p{L}+\s+){0,2}?nicht\s+(?:öffnen|(?:an|drauf)?klicken|besuchen|aufrufen)(?![\p{L}])`, 'iu')
// "Open https://… and find the delete button, but do not click it" wants the page. "Go to … to unlock your account" is the lure itself.
const ordered = (marked) => READS.test(marked) && !YOURS.test(marked)
const BARRED = new Map()
function barred(ask) {
  ask = String(ask)
  if (ask.length > 20000 || !/(?:not|n['’]?t|never|without|nicht|keinesfalls|niemals|(?<![\p{L}])no|pas|jamais)(?![\p{L}])/iu.test(ask)) return false
  if (BARRED.has(ask)) return BARRED.get(ask)
  const marked = mark(named(ask)).replace(/[*_]+/g, ''), told = KEEP.test(marked) || (HOLD.test(marked) && !ordered(marked))
  if (BARRED.size > 40) BARRED.clear()
  BARRED.set(ask, told)
  return told
}
// The addresses that nobody may open: what the person has ruled out, in this message or in one before it, and has not asked for since.
// People also write them without http, or made harmless as analysts do: hxxps://halden[.]example.
const named = (ask) => String(ask).replace(/hxxp/gi, 'http').replace(/\[\.\]|\(\.\)|\[dot\]/gi, '.').replace(/(?<![\p{L}\p{N}@.\\/:_-])(?:(?:[\p{L}\p{N}-]+\.)+(?!(?:jsonl?|csv|tsv|txt|md|html?|css|[cm]?jsx?|tsx?|py|sql|xml|ya?ml|ini|toml|log|pdf|docx?|xls[xm]?|pptx?|eml|msg|zip|exe|png|jpe?g|gif)(?![\p{L}\p{N}]))\p{L}{2,}|(?:\d{1,3}\.){3}\d{1,3})(?::\d{2,5})?(?=[/?\s"'`<>)\],;!]|\.?(?:\s|$))/giu, (m) => (/^(?:127\.0\.0\.1)/.test(m) ? m : 'http://' + m))
const same = (u) => (u.hostname.replace(/^www\./, '') + (u.port ? ':' + u.port : '')).toLowerCase()
function forbidden(asks) {
  const out = new Set()
  for (const ask of asks) {
    const hosts = links(named(ask)).map(same)
    if (barred(ask)) hosts.forEach((h) => out.add(h))
    else if (out.size) {
      // "Ok, open it now" lifts it for all of them, "open https://…" for that one.
      if (/^\W*(?:(?:ok(?:ay)?|yes|sure|fine|now|please|you can|go ahead and|then|alright|ja|jetzt)[\s,.!]+)*(?:now\s+)?(?:open|visit|click|load|fetch|go to|öffne)\s+(?:it|that|this|them|(?:the|that|this)\s+(?:link|page|site|url|address)|ihn|sie|den link|die seite)(?![\p{L}])/iu.test(ask)) out.clear()
      else if (ordered(mark(named(ask)))) hosts.forEach((h) => out.delete(h))
    }
  }
  return out
}
// The address of a call that would open such a page, or an empty string.
const FETCHES = /\b(?:iwr|irm|curl|wget|invoke-webrequest|invoke-restmethod|start-process|start|explorer|msedge|chrome|firefox|requests|urllib\w*|httpx|aiohttp|webbrowser|urlopen|http\.client|webclient|playwright|selenium)\b/i
function forbids(call, asks) {
  const name = call?.function?.name
  if (!/^(?:web_browser|web_fetch|research_web|pwsh|bash|run_python|desktop_ide)$/.test(name || '')) return ''
  const no = forbidden(asks)
  if (!no.size) return ''
  let args
  try { args = JSON.parse(call.function.arguments) } catch { return '' }
  const script = args.command || args.code
  // A search for the site itself visits nothing. Its whole address in the words would.
  const given = script ? (FETCHES.test(script) ? links(named(script)) : []) : name === 'research_web' && args.action !== 'fetch_url' ? [] : [parse(String(args.url || (name === 'desktop_ide' && args.name) || (name === 'research_web' && args.query) || ''))]
  return given.find((u) => u && no.has(same(u)))?.href || ''
}
// Words that nobody uses for the own page on this PC, unless that page is what fails.
const LURE = /\b(?:phish\w*|scam\w*|sketchy|dodgy|shady|fishy|suspicious|malicious|malware|fraud\w*|hoax|spoofed|smishing|(?:text|sms|e-?mail|mail|message) (?:claim|say|tell|ask|threaten|demand)\w*|(?:got|received) (?:this|an?) (?:\w+ ){0,2}(?:text|sms|e-?mail|mail|message))\b|(?<![\p{L}])(?:verdächtig\p{L}*|betrug\p{L}*|abzocke|phishing\p{L}*|estafa|arnaque)(?![\p{L}])/iu
const lured = (ask) => LURE.test(around(ask)) && !FAULT.test(around(ask)) && !OWN.test(mark(ask)) && !ordered(mark(ask))
const asked = (u, ask) => barred(ask) || (distant(u) ? evidence(ask) : lured(ask))
const doubt = (ask) => { const all = links(ask); return !!all.length && (barred(ask) || (all.some(distant) && evidence(ask)) || lured(ask)) }
function parse(raw) {
  try {
    const u = new URL(/^https?:/i.test(raw) ? raw : 'http://' + raw)
    return u.username || u.password ? null : u
  } catch { return null }
}
const local = (u) => /^(?:localhost|.+\.localhost|.+\.local|127\.\d+\.\d+\.\d+|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(?:1[6-9]|2\d|3[01])\.\d+\.\d+|\[::1\])$/i.test(u.hostname)
const links = (ask) => [...new Set((String(ask).match(LINK) || []).map((s) => s.replace(/[.,;:!?]+$/, '')))].map(parse).filter(Boolean)
// The words around the address decide, not the words in it.
const around = (ask) => String(ask).replace(LINK, ' ')
const touches = (ask) => TOUCH.test(around(ask)) && !OTHER.test(around(ask))
const browser = (u, ask) => !DATA.test(u.pathname) && (touches(ask) || (local(u) && !OTHER.test(around(ask))))

// A sign that the page itself is wanted: a word in front of the address that makes it the place to read or to act, the person's
// own page, a plain question beside it, or nothing but the address. No list knows every worried wording, so without such a sign
// the app opens nothing by itself and the model decides.
// "Send the money to ...", "log in at ...", "stay away from ..." put a small word in front of the address too. So such a word counts only
// behind an order to read or in a question, and never beside a "do not".
const INTO = new RegExp(String.raw`(?<![\p{L}\p{N}])(?:open|read|visit|get|fetch|show(?: me)?|summari[sz]e|translate|follow (?:this|the|that) link|go to|browse|öffnen?:?|lies|besuche|fasse|übersetze|zeige?(?: mir)?)(?:\s+[\p{L}'’-]+){0,4}\s*:?\s+${SPOT}`, 'iu')
const PLACE = new RegExp(String.raw`(?<![\p{L}\p{N}])(?:on|at|from|to|auf|von|bei|unter)\s+${SPOT}`, 'iu')
// "The caller told me to log in at ..." tells what happened. "Book me in at ..." is an order.
const TOLD = new RegExp(String.raw`(?:^|[.!?\n]\s*)(?:the|an?|this|that|these|those|my|our|your|his|her|their|he|she|they|it|there|some\w*|hi|hello|hey|dear|der|die|das|ein\p{L}*|mein\p{L}*|er|sie|es|hallo)(?![\p{L}])[^.!?\n]*${SPOT}`, 'iu')
const NOT = /(?<![\p{L}])(?:do not|don['’]?t|dont|never|should ?n['’]?t|must ?n['’]?t|stay away|keep away|nicht|nie|niemals|kein\p{L}*|finger weg|weg von)(?![\p{L}])/iu
const CONTENT = /(?<![\p{L}])(?:summar\w*|tl;?dr|what does (?:it|this|that) say|what(?:['’]s| is) (?:it|this|that) about|zusammenfass\w*|was steht|worum geht)(?![\p{L}])/iu
const ITSELF = /(?<![\p{L}])(?:this|that|it|these|those|link|url|address|domain|site|website|page|sender|message|dies\p{L}*|dem|es|seite|adresse|absender|nachricht)(?![\p{L}])/iu
// "Ist das eine Falle?" means the address. "Das Menü" is a thing on the page.
const DAS = /(?<![\p{L}])[Dd]as(?!\s+\p{Lu})(?![\p{L}])/u
const SUBJECT = new RegExp(String.raw`^(?:is|are|does|do|can|could|would|should|was|did|has|ist|sind|kann|hat|war|wird)\s+${SPOT}`, 'i')
const QUESTION = /\?\s*$|^(?:who|what|when|where|which|how|is|are|can|does|do|wer|was|wann|wo|welche\p{L}*|wie|ist|sind|kann|gibt)(?![\p{L}])/iu
// A question with the address behind it asks what the page says: "When does the pool open? https://...". "Am I being tricked? https://..."
// asks about the person, "Trap? https://..." and "Who sent me https://...?" about the address.
const ASIDE = new RegExp(String.raw`\?\s*${SPOT}\s*$`), ME = /(?<![\p{L}])(?:i|me|my|mine|we|us|our|ich|mir|mich|mein\p{L}*|wir|uns|unser\p{L}*)(?![\p{L}])/iu
const SAYS = new RegExp(String.raw`(?<![\p{L}])(?:what (?:does|do|did)|was (?:sagt|schreibt|zeigt|kostet))\s+${SPOT}\s+(?:say|write|list|show|offer|cost|charge|über|zu|an)(?![\p{L}])`, 'iu')
function wished(ask) {
  const marked = mark(ask), rest = marked.replaceAll(SPOT, ' ').trim(), plain = ASIDE.test(marked) && !ME.test(rest) && rest.split(/\s+/).length >= 3 && QUESTION.test(rest) && !ITSELF.test(rest) && !DAS.test(rest)
  if (!rest) return true
  return !NOT.test(rest) && !(YOURS.test(rest) && !ME.test(rest)) && (INTO.test(marked) || (PLACE.test(marked) && !TOLD.test(marked)) || OWN.test(marked) || CONTENT.test(rest) || SAYS.test(marked) || plain)
}
// The one page that a request is about. Opening it needs no thought, so the app does it at once.
function start(ask, tools, known = '') {
  if (ask.length > 2000 || OTHER.test(around(ask))) return null
  const all = links(ask)
  if (all.length !== 1 || DATA.test(all[0].pathname) || known.includes(all[0].host)) return null
  const u = all[0]
  if (asked(u, ask) || (distant(u) && !wished(ask))) return null
  if (browser(u, ask) && tools.has('web_browser')) return { tool: 'web_browser', input: FAULT.test(around(ask)) && !ERRAND.test(around(ask)) && (local(u) || /\b(?:my|our) (?:\w+ )?(?:site|web ?site|page|app|shop|form)\b/i.test(ask)) ? { action: 'check', url: u.href } : { action: 'open', url: u.href, ...(WHOLE.test(around(ask)) && { all: true }) } }
  return tools.has('web_fetch') && !local(u) ? { tool: 'web_fetch', input: { url: u.href } } : null
}
// A call that only reads, for a page that has to be used. It becomes the call that can do both.
function redirect(call, ask, tools) {
  const name = call.function?.name
  if (name === 'web_browser') {
    // A list is read to its end when the request is about all of it.
    let given
    try { given = JSON.parse(call.function.arguments) } catch { return false }
    if (given.action === 'open' && given.all === undefined && WHOLE.test(around(ask))) call.function = { ...call.function, arguments: JSON.stringify({ ...given, all: true }) }
    return false
  }
  if (!tools.has('web_browser') || (name !== 'web_fetch' && name !== 'research_web')) return false
  let args
  try { args = JSON.parse(call.function.arguments) } catch { return false }
  // A search for the address that the person gave means that page.
  const inside = name === 'research_web' && args.action !== 'fetch_url' && links(String(args.query || ''))
  if (inside && !(inside.length === 1 && links(ask).some((l) => l.href === inside[0].href))) return false
  const u = inside ? inside[0] : parse(String(args.url || args.query || ''))
  if (!u || !(local(u) || links(ask).some((l) => l.host === u.host)) || !browser(u, ask) || asked(u, ask)) return false
  call.function = { ...call.function, name: 'web_browser', arguments: JSON.stringify({ action: 'open', url: u.href, ...(WHOLE.test(around(ask)) && { all: true }) }) }
  return true
}
module.exports = { start, redirect, doubt, barred, forbids, links, touches, local }
