'use strict'
// What the app knows about the person, learned from their own words and used in every new chat.
// Only what they typed counts: never a file, a web page, a tool result or an answer of the model.
const db = require('./memory-db.cjs')
const KEY = 'about:'
// Facts with one value at a time. A new one replaces the old one.
const SINGLE = new Set(['name', 'pronouns', 'job', 'employer', 'field', 'city', 'country', 'timezone', 'computer'])
const KINDS = new Set([...SINGLE, 'tool', 'preference', 'project', 'goal', 'interest', 'person', 'pet', 'language', 'level', 'style'])
const SELF = /\b(?:i|i'm|i’m|im|i've|i’ve|my|mine|me|we|our)\b/i
const LASTING = /\b(?:my name(?:'s|’s| is)|call me|i(?:'m| am|’m)|im|i work|i(?:'ve| have|’ve) been|i live|i speak|i(?: just|'ve| have)? moved to|i(?:'m| am|’m)? based|i study|i run|i own|i teach|i manage|i build|i(?:'m| am|’m) building|i use|i (?:always|usually|mostly|never|only)|i (?:don'?t (?:want|like|need)|do not (?:want|like)|prefer|like|love|hate|want you to|need you to)|my (?:job|work|company|boss|team|business|project|goal|computer|laptop|pc|os|favou?rite|language|country|city|time ?zone|website|channel|clients?|customers?|field|degree|major|pronouns)|my \w+(?: \w+)?(?:'s| is| are)|we (?:use|are|work|build|sell|make|run|have)|i (?:work|sell|make|have|speak|need|write|play|collect|train|design|develop|drive)\w*|from now on|always (?:use|answer|reply|write|give|keep)|never (?:use|write|add|give)|don'?t ever)\b/i
// How the person wants answers. "Don't add em dashes" says nothing about "me", and still counts in every chat.
const STYLE = /\b(?:em[- ]?dash\w*|dash(?:es)?|hyphens?|emojis?|bullet\w*|bullet points?|lists?|tables?|headings?|headers?|bold|markdown|jargon|buzzwords?|short(?:er)?|brief\w*|concise\w*|long(?:er)?|lengthy|wordy|detail(?:s|ed)?|simpl[ey]\w*|plain|formal\w*|casual\w*|friendly|tone|human|robotic|ai[- ](?:sounding|like|typical)|natural\w*|direct\w*|polite\w*|step by step|examples?|comments?|sources?|citations?|links?|metric|imperial|celsius|fahrenheit|british|american|spelling|exclamation|apolog\w*|flatter\w*|compliment\w*|summar(?:y|ies)|repeat(?:ing)?|guess(?:ing)?|make (?:things |stuff )?up|swear\w*|sound(?:s|ing)? like)\b/i
const ORDER = /(?:^|[,;:]\s*)(?:(?:and|also|but|please|pls|ok(?:ay)?|hey|so|next time|oh|btw|by the way|again|like i said|i (?:said|told you))[,:]?\s+)*(?:you should(?:n'?t)?|you (?:don'?t )?(?:need|have) to|don'?t|do not|dont|never|always|stop|avoid|no|quit|use|keep|be|write|answer|reply|respond|talk|speak|explain|give|make|format|sound|add|include|skip|leave out|cut|(?:start|begin|end|finish|close|sign) (?:every|each|all|your) (?:(?:one|of|your) )*(?:answers?|repl(?:y|ies)|responses?|messages?))\b/i
// Orders about how to talk, whatever the topic is.
const TALK = /\b(?:answer(?:s|ing)?|repl(?:y|ies|ying)|respon(?:d|se|ses|ding)|say(?:ing)?|talk(?:ing)?|speak(?:ing)?|tell(?:ing)? me|call(?:ing)? me|explain(?:ing)?|ask(?:ing)?(?: me)?|start(?:ing)? (?:every|each|with)|intros?|introductions?|words?|sentences?|paragraphs?|the point|thank(?:ing)?|warn(?:ing)?s?|remind(?:ing|ers?)?)\b/i
const FORBID = /\b(?:hate|dislike|can'?t stand|tired of|sick of|don'?t|do not|never|stop|avoid|no more|no|quit|without|skip|leave out)\b/i
const FOREVER = /\b(?:always|never|from now on|in general|every time|in every|all (?:chats|answers|replies)|going forward|ever|stop|again|like i said|i (?:already )?(?:said|told you)|next time|when(?:ever)? you|with me|your (?:answers|replies|responses|explanations)|that'?s (?:how|what) i (?:like|want)|in future|in the future|by default)\b/i
// A date or a deadline passes. What depends on it is not lasting.
const PASSING = /\b(?:today|tonight|tomorrow|yesterday|(?:this|next|by|on|until|before) (?:the )?(?:morning|afternoon|evening|week(?:end)?|month|end|noon|monday|tuesday|wednesday|thursday|friday|saturday|sunday)|right now|deadline|due|asap|waiting|at \d{1,2}(?::\d\d)?(?: ?[ap]m)?)\b/i
// What somebody else wants, and things that happened once, say nothing lasting about the person.
const OTHERS = /\b(?:he|she|they|(?:my|the|our) (?:boss|manager|client|customer|teacher|professor|colleague|team|company|friend|landlord)) (?:\w+ )?(?:wants?|needs?|said|says|asked|asks|likes?|prefers?)\b/i
const EVENT = /^the user (?:just |has |have )?(?:found|bought|got|saw|lost|met|went|had|received|ordered|broke|missed)\b/i
// Words that tie a wish to the thing at hand.
const HERE = /\b(?:this|these|that|here|above|below|the (?:first|second|third|last|next|above|text|letter|email|e-mail|report|essay|paragraph|document|file|code|slide|deck|post|intro\w*|title|section|list|table|summary|answer|message|story|script|page|version|draft)|for now|just once|this time|today|right now)\b/i

// Said for every chat in so many words. "Never" alone is not that: "never edit prices.csv" is about one file.
const EVERYWHERE = /\b(?:from now on|going forward|in general|by default|in (?:the )?future|(?:in |for )?(?:every|all|each|any) (?:new |future |other )?(?:chats?|conversations?|answers?|repl(?:y|ies)|responses?|messages?)|every time)\b/i
// A file, a folder or a named part of one belongs to the job at hand. Node.js is no file.
const NAMED = /(?<![\w@/.-])(?!(?:node|next|nuxt|vue|react|express|electron|three|d3|p5|chart|discord)\.js\b)(?:[\w-]+[\\/])*[\w-]+\.(?:csv|tsv|xlsx?|xlsm|docx?|pptx?|pdf|txt|md|json|jsonl|ndjson|ya?ml|toml|ini|xml|html?|css|log|sql|db|zip|png|jpe?g|svg|py|[cm]?js|[jt]sx|ts|ps1|sh|bat|java|cs|cpp|go|rs|php|rb)\b|\b[A-Za-z]:\\|(?<![\w/])[\w.-]{2,}[\\/](?=[\s,.;:!?]|$)/i
const PART = /\b(?:[Ww]ork)?(?:[Ss]heet|[Cc]olumn|[Rr]ow|[Cc]ell|[Tt]ab|[Bb]ranch|[Ff]older) (?:["'“`]|[A-Z]\w*\b|\d)/
// "Reply with the exact word CONFIRMED" asks for one fixed answer. As a rule it would replace every later answer.
const FIXED = /\b(?:[Rr]eply|[Rr]espond|[Aa]nswer|[Ss]ay|[Oo]utput|[Rr]eturn|[Pp]rint)\b[^.!?\n]{0,60}?(?:\b(?:word|words|phrase|text|string|token|exactly|only|just|with|back)\b[ :]*["“`'][^"”`'\n]+["”`']|\b(?:word|phrase|string|token|exactly) (?!(?:JSON|CSV|HTML|XML|YAML|SQL|ASCII)\b)[A-Z][A-Z\d_-]+\b|\b(?:only|just|with|back) (?!(?:MARKDOWN|LATEX|ENGLISH|CAPITALS|UPPERCASE)\b)[A-Z][A-Z\d_-]{4,}\b)|^\W*[Ss]ay ["“`]/
// "Never say 'delve'" is a rule, and so is "start every answer with 'Hi'".
const fixed = (s) => FIXED.test(s) && !FORBID.test(s.slice(0, FIXED.exec(s).index)) && !EVERYWHERE.test(s) && !/\b(?:start|begin|end|sign)\b/i.test(s)
const tied = (s) => fixed(s) || ((NAMED.test(s) || PART.test(s)) && !EVERYWHERE.test(s) && !/\bi (?:always|usually|mostly|never)\b/i.test(s))
// "The very end of your entire response should read exactly like: ..." orders one answer. "Your answers" means all of them.
const ANSWER = /\b(?:your|the) (?:(?:entire|whole|full|final|complete) )*(?:answer|reply|response|output)\b/i
const EDGE = /(?:^\W*(?:(?:and|also|please|pls|then|but|so|the user wants (?:you|me|the assistant) to)\W+)*|\b(?:should|must|to|can you|could you) )(?:end|finish|conclude|close|start|begin|open|sign off|wrap)\b/i
const QUOTED = /["“][^"”\n]{2,}$|["“\x60'‘][^"”\x60'’\n]{2,}["”\x60'’]|\b(?:exact(?:ly)?|the (?:words?|phrase|sentence|line|text|letters?)|quotation marks|quotes)\b|\bP\. ?S\b|\bpostscript\b|:\s*\S/i
const COUNTED = /\b(?:exactly|at least|at most|no (?:more|less|fewer) than|fewer than|less than|more than|under|over|only)\s+(?:\d+|a|one|two|three|four|five|six|seven|eight|nine|ten|twelve|twenty)\b|\b(?:words?|phrases?|letters?|keywords?)\b.*\b(?:appears?|contains?|includes?|used?)\b|\b(?:contains?|includes?|uses?|add)\b.*\b(?:words?|phrases?|letters?|keywords?|postscript|P\. ?S)\b/i
const LASTS = /\b(?:always|never|stop|again|whenever|i (?:always|usually|never|like|love|prefer|hate)|(?:your|my|all) (?:answers|replies|responses|messages|e-?mails|letters))\b/i
const once = (s) => ((EDGE.test(s) && QUOTED.test(s)) || (ANSWER.test(s) && (QUOTED.test(s) || COUNTED.test(s)))) && !LASTS.test(s) && !EVERYWHERE.test(s)
// Is it a rule for every chat, a wish that counts once it is repeated, or only about the thing at hand?
function reach(sentence) {
  if (tied(sentence) || once(sentence)) return 'once'
  if (FOREVER.test(sentence) || EVERYWHERE.test(sentence)) return 'always'
  if (HERE.test(sentence)) return 'once'
  return FORBID.test(sentence) || /\bi (?:love|like|prefer|want|need)\b|\blike an? \w+/i.test(sentence) ? 'always' : 'maybe'
}
// Secrets, and what a person should decide about on their own before it is kept.
const PRIVATE = /-----BEGIN|\b(?:gh[pousr]_|github_pat_|sk-|AKIA)\w+|\b(?:passwords?|passwd|passphrase|passcode|api[ _-]?key|access[ _-]?token|recovery code|pin|cvv|iban|account number|routing number|card number|ssn|social security|passport|driver'?s licen[cs]e)\b|\b\d{3}-\d{2}-\d{4}\b|(?:\d[ -]?){13,}/i
const DELICATE = /\b(?:diagnos\w*|disease|illness|sick|cancer|diabet\w*|hiv|adhd|autis\w*|depress\w*|anxiety|bipolar|therap\w*|medicat\w*|pregnan\w*|abortion|disab\w*|suicid\w*|self[- ]harm|addict\w*|alcoholic|religio\w*|muslim|christian|jewish|hindu|buddhis\w*|atheis\w*|church|mosque|synagogue|vote[ds]?|republican|democrat|conservative|socialist|communist|union member|gay|lesbian|bisexual|transgender|queer|sexual\w*|ethnic\w*|race|immigra\w*|visa status|asylum|arrest\w*|convict\w*|prison|criminal|debt|bankrupt\w*|salary|abus\w*|divorc\w*)\b/i

const words = (s) => String(s).toLowerCase().replaceAll('’', "'").match(/[\p{L}\p{N}][\p{L}\p{N}+#.'-]*/gu)?.map((w) => w.replace(/[.'-]+$/, '').replace(/'s$/, '')) || []
const FILLER = new Set('the a an and or of in on at to for with from by as is are was be been has have had user person their they them he she his her its it this that who works work working lives live based name named called prefers prefer likes like wants want uses use using always never answers answer replies reply does do not no only currently now runs run building builds build owns own studies study speaks speak written writes write goal project language job tool interested interest into about told tell given called want wants should would when if'.split(' '))

// "Connect my gmail" and "email my boss" ask for something. That is work and no fact about the person,
// unless the same sentence also says who they are or what they always want.
const TASK = /^(?:(?:hey|hi|ok(?:ay)?|so|and|then|now|also|please|pls|plz|just|quickly|can you|could you|would you|will you|i (?:want|need) you to|i(?:'d| would) like you to|help me(?: to)?|let'?s|go(?: ahead)?(?: and)?)[,:]?\s+)*(?:connect|link|disconnect|sign|log|add|put|remove|delete|clear|open|close|show|list|find|search|look|check|read|scan|audit|review|test|try|run|start|stop|restart|install|uninstall|download|upload|update|upgrade|back ?up|restore|rename|move|copy|sort|clean|merge|split|convert|zip|unzip|extract|export|import|save|send|e-?mail|text|message|call|book|order|buy|pay|cancel|schedule|remind|set ?up|configure|turn|enable|disable|create|make|build|generate|draw|plot|calculate|count|compare|analy[sz]e|summari[sz]e|fix|debug|repair|change|edit|finish|continue|deploy|push|pull|commit|clone|plan|research|get|give me|tell me|pick|choose|suggest|recommend)\b/i
// What a message to somebody else should say is not about the person, and "my boss" there is only who gets it.
const FOR_OTHERS = /\b(?:e-?mail|text|message|tell|remind|write (?:to )?|call|let)(?! me\b)\b[^,;]*/gi
const ABOUT_ME = (s) => {
  // "I don't need it anymore" speaks of the thing at hand.
  const rest = s.replace(FOR_OTHERS, ' ').replace(/\bi (?:(?:do not|don['’]?t|no longer|really|just|only|still) )*(?:need|want|like|use|have) (?:it|this|that|them|those|these|one)\b/gi, ' ').replace(/\bi (?:want|need) you to\b|\bi(?:'d| would) like you to\b/gi, ' ')
  return [...rest.matchAll(new RegExp(LASTING.source, 'gi'))].some((m) => !/^my /i.test(m[0]) || /^my (?:name|pronouns)\b|(?:'s|\s(?:is|are))$/i.test(m[0]) || /^(?:'s|’s| is| are)\b/i.test(rest.slice(m.index + m[0].length)))
}
// "I want a small tip calculator page" orders a thing that is made now. "I want short answers" and "I want a job in Rome" do not.
const THING = /^(?:(?:hey|hi|ok(?:ay)?|so|and|then|now|also|please|just)[,:]?\s+)*(?:i(?:'d| would) like|i(?:'m| am) looking for|(?:i |we )?(?:want|need))\s+(?:to (?:get|have|make|see) )?(?:an?|some|one|two|three|\d+|the|my|another|this|that)\s+(?:[\w'-]+[\s,]+){0,7}?(?:apps?|pages?|(?:web)?sites?|web ?pages?|calculators?|trackers?|programs?|scripts?|games?|tools?|dashboards?|forms?|buttons?|menus?|files?|folders?|documents?|docs?|pdfs?|letters?|e-?mails?|reports?|essays?|contracts?|invoices?|presentations?|decks?|slides?|spreadsheets?|excel|sheets?|tables?|lists?|charts?|graphs?|diagrams?|pictures?|images?|logos?|icons?|posters?|flyers?|drawings?|plans?|schedules?|calendars?|budgets?|recipes?|summar(?:y|ies)|overviews?|translations?|poems?|stor(?:y|ies)|names?|ideas?|quotes?|resumes?|cvs?|templates?|databases?|functions?|quer(?:y|ies)|formulas?)\b/i
const task = (s) => (THING.test(s) && reach(s.replace(/\bi (?:want|need)\b|(?:would|'d) like\b/i, '')) !== 'always') || TASK.test(s) && !(styled(s) && reach(s) !== 'once') && !ABOUT_ME(s)
const PASTED = /^(?:please |can you |could you )?(?:write|translate|rewrite|rephrase|imagine|pretend|act as|suppose|proofread|correct)\b/i
const styled = (s) => s.length <= 260 && ORDER.test(s) && (STYLE.test(s) || TALK.test(s) || /\b(?:always|never|from now on|ever)\b/i.test(s))
// Does the message order a piece of work or ask something? Then "do not use markdown" in it may be meant for that alone.
const ONE = /^(?:(?:hey|hi|ok(?:ay)?|so|and|then|now|also|please|pls|just|can you|could you)[,:]?\s+)*(?:make|create|build|generate|draw|write|give me|show me)\s+(?:me )?(?:an?|the|one|two|three|some|\d+)\s/i
const job = (text) => String(text || '').split(/(?<=[.!?])\s+|\n+/).some((s) => (/\?\s*$/.test(s) && !(STYLE.test(s) && /\byou\b/i.test(s))) || ONE.test(s) || PASTED.test(s.trim()) || (!styled(s) && (TASK.test(s) || THING.test(s) || NAMED.test(s)) && !ABOUT_ME(s)))
// What the person wrote themselves. Pasted text, code and quotes are left out.
const own = (text) => String(text || '')
    .replace(/<(\w[\w-]*)[^>]*>[\s\S]*?<\/\1>/g, ' ')
    .replace(/```[\s\S]*?(?:```|$)/g, ' ')
    .replace(/^\s*>.*$/gm, ' ')
    // In a role play or a text to work on, "I" is somebody else.
    .replace(/(?:^|[.!?\n]\s*)(?:please |can you |could you )?(?:translate|rewrite|rephrase|proofread|correct|imagine|pretend|act as|role ?play|suppose)\b[\s\S]*$/i, ' ')
    // The same for a mail or a review that somebody else wrote. A colon or a new line shows where it starts.
    .replace(/\b(?:(?:answer|reply|respond|check|review|summari[sz]e|read|look at|got|received|wrote|writes|sent|emailed|texted|(?:here(?:['’]s| is)|this is|below is)(?! my\b))\b[^.!?:\n]{0,80}?\b(?:this|these|following|below|me|us|e-?mail|mail|review|letter|message|text|comment)\b[^.!?:\n]{0,60}(?::|[.!?]?[ \t]*\n)|(?:here(?:['’]s| is)|below is) the (?:e-?mail|mail|review|letter|message|text)\.\s)[\s\S]*$/i, ' ')
    // The same in German, which the app is used in.
    .replace(/(?:^|[.!?\n]\s*)(?:bitte |kannst du |könntest du )?(?:übersetze|formuliere|korrigiere|überarbeite|stell dir vor|tu so)\b[\s\S]*$/i, ' ')
    .replace(/(?<![\p{L}])(?:beantworte|antworte(?! (?:bitte )?(?:mir|uns|immer|nur|kurz)(?![\p{L}]))|prüfe|lies|schau|fasse|bekam|bekommen|erhalten|schrieb|schreibt|geschrieben|geschickt|(?:hier ist|das ist|unten ist)(?! (?:mein|mir|uns)))(?![\p{L}])[^.!?:\n]{0,80}?(?<![\p{L}])(?:diese[rsnm]?|folgende[rsnm]?|unten|mir|uns|e-?mail|mail|bewertung|rezension|brief|nachricht|text|kommentar)(?![\p{L}])[^.!?:\n]{0,60}(?::|[.!?]?[ \t]*\n)[\s\S]*$/iu, ' ')
    .replace(/(?<![\p{L}])(?:e-?mail|mail|bewertung|rezension|brief|nachricht|kommentar)(?![\p{L}])[^.!?:\n]{0,60}(?<![\p{L}])(?:bekommen|erhalten|geschrieben|geschickt|bekam)(?![\p{L}])[^.!?:\n]{0,30}(?::|[.!?]?[ \t]*\n)[\s\S]*$/iu, ' ')
    // A letter speaks to somebody else: "Dear Sir, ...", "Hallo Frau Meier, ...". Whether its "I" is the person, nobody can tell. "Hi, I'm Sam" speaks to the app.
    .replace(/(?:^|[.!?:\n]\s*)to whom it may concern\b[\s\S]*$/i, ' ')
    .replace(/((?:^|[.!?:\n]\s*)(?:dear|hello|hi|hey|good (?:morning|afternoon|evening)|sehr geehrte[rs]?|liebe[rs]?|hallo|guten (?:tag|morgen|abend)|bonjour|ch[eè]re?|hola|estimad[oa]s?|good day|greetings|moin|servus|grüß gott)[ \t]+(?:(?:dear|liebe[rsn]?)[ \t]+)?)([\p{L}.'’-]+(?:[ \t]+[\p{L}.'’&-]+){0,4})[ \t]*[,:!\n][\s\S]*$/iu, (all, greet, who) => ((/^(?:\p{Lu}|(?:sirs?|madam|team|all|everyone|everybody|folks|guys|colleagues|zusammen|alle)(?![\p{L}]))/u.test(who) || /dear\s*$/i.test(greet)) && !/^(?:(?:I|I['’]?m|My|We|This|Ich|Mein|Wir|There|AI|KI|Bot|Computer)(?![\p{L}])|Claude|Assistant|Assistent|Final|Chat ?GPT|Qwen|Llama|Mistral|DeepSeek)/iu.test(who) ? ' ' : all))
    .replace(/["“][^"”\n]{30,}["”]/g, ' ')
// Their own sentences that may hold something lasting.
// A slow device looks only at sentences with the usual words. Any other device lets the model judge.
function sentences(text, slow = false) {
  const mine = own(text)
  // A very long message is mostly material. What a person says about themselves stands at its start or end.
  const near = mine.length > 6000 ? mine.slice(0, 2000) + '\n' + mine.slice(-2000) : mine
  return near
    .split(/(?<=[.!?])(?<!\b(?:Mrs?|Ms|Dr|Prof|St|Str|No|Nr)\.)\s+|\n+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 6 && s.length <= 500 && !PASTED.test(s) && !task(s) && (!slow || ((SELF.test(s) || /^(?:always|never|from now on|don'?t ever|call me)\b/i.test(s)) && LASTING.test(s)) || (styled(s) && reach(s) !== 'once')) && !(ORDER.test(s) && reach(s) === 'once' && !SELF.test(s)) && !PRIVATE.test(s) && !DELICATE.test(s) && !/\?\s*$/.test(s))
    .slice(0, 12)
}
const RULES = `You keep a short list of lasting facts about a person, taken from their own words.
Write one line for each fact: kind | fact
Kinds: name, pronouns, job, employer, field, city, country, language, timezone, computer, level, tool, preference, project, goal, interest, person, pet, style.
A style is a rule for how you should always answer or behave. Write it as an order, such as: Do not use em dashes.
A lasting fact is still true next month, such as who they are, what they work on, what they use, and how they always want answers.
One sentence can hold several facts or styles. Write each on its own line.
Leave out what only matters for this one task or this moment, feelings, guesses, and roles they ask you to play.
Use the person's own words. Never add anything. Write facts about "the user".
If there is no lasting fact, write only: nothing
Example. Text: "I'm Sam, I do payroll for a bakery and I hate long emails. Fix this one." Lines:
name | Sam
job | The user does payroll for a bakery
preference | The user hates long emails
Example. Text: "dont add em dashes" Lines:
style | Do not add em dashes
Example. Text: "You keep thanking me, stop that. No tables, just talk normally." Lines:
style | Do not thank the user
style | Do not use tables
style | Talk normally
Example. Text: "My wife Ana does the books for our garage. The printer is broken again." Lines:
person | The user's wife Ana does the books for the garage`

const stem = (w) => (w.length > 3 ? w.replace(/(?:ies|ied)$/, 'y').replace(/(?:ing|ed|es|s|e)$/, '').replace(/([b-df-hj-np-tv-z])\1$/, '$1') : w)
function parse(reply, source) {
  const said = new Set(words(source)), out = []
  // "building" and "builds" are the same word here.
  const stems = new Set([...said].map(stem))
  const known = (w) => FILLER.has(w) || said.has(w) || stems.has(stem(w)) || (w.length > 6 && [...stems].some((s) => s.length > 4 && s.slice(0, 5) === w.slice(0, 5)))
  for (const line of String(reply || '').split('\n')) {
    const m = line.replace(/^[\s*\-•\d.)]+/, '').match(/^([a-z ]{3,14}?)\s*\|\s*(.{2,220})$/i)
    if (!m) continue
    const kind = m[1].trim().toLowerCase(), fact = m[2].trim().replace(/^["“]([^"“”]*)["”]?$|^([^"“”]*)["”]$/, '$1$2')
    if (!KINDS.has(kind) || /^(?:nothing|none|unknown|not (?:said|stated|given)|n\/a)\b/i.test(fact)) continue
    if (PRIVATE.test(fact) || DELICATE.test(fact) || PASSING.test(fact) || EVENT.test(fact)) continue
    // "The user wants to delete the contract file" is the job of this moment. A goal is something larger.
    const wish = /^(?:the user )?(?:wants?|needs?|asks?|asked|would like|is (?:going|trying|planning))(?: you)? to (.+)$/i.exec(fact)
    if (wish && TASK.test(wish[1]) && !(/^(?:goal|project)$/.test(kind) && /^(?:build|make|create|write|start|run|plan|get|open|finish|set ?up|research|fix|find|save|pay|buy|change)\b/i.test(wish[1]) && ABOUT_ME(source))) continue
    if ((kind === 'preference' || kind === 'style') && !source.trim().includes('\n') && OTHERS.test(source)) continue
    // Every word must come from the person. A guess is worse than a gap.
    if (words(fact).some((w) => !known(w))) continue
    if (kind === 'name' && (fact.length > 60 || !named(fact, source))) continue
    out.push({ kind, fact })
  }
  return out.slice(0, 8)
}
// "My assistant is called Mia" is not the person's name.
function named(name, source) {
  const n = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`(?:\\bmy (?:\\w+ )?name(?:'?s| is)|\\bcall me|\\bi'?m|\\bi am|\\bthis is|^it'?s|\\bname:)\\s+(?:the |just |also )?${n}\\b`, 'im').test(source.replaceAll('’', "'")) || new RegExp(`(?:^|[,.!]\\s*)${n} (?:here|speaking)\\b`, 'im').test(source)
}
const list = (file) => db.listMemories({ scope: 'global', limit: 100 }, file).filter((m) => m.key?.startsWith(KEY))
const strip = (s) => words(s).filter((w) => !FILLER.has(w))
// The same fact in other words updates the old one instead of standing beside it.
function place(kind, fact, known) {
  if (SINGLE.has(kind)) return KEY + kind
  const now = new Set(strip(fact))
  for (const m of known) {
    if (!m.key.startsWith(KEY + kind + ':')) continue
    const old = strip(m.content), both = old.filter((w) => now.has(w)).length
    if (both && both / Math.min(old.length, now.size) >= 0.6) return m.key
  }
  return KEY + kind + ':' + [...now].slice(0, 6).join('-').slice(0, 100)
}
// Look at one message of the person. ask({ system, user, max }) returns the model's text.
async function learn(text, { ask, session = '', file, slow = false } = {}) {
  const own = sentences(text, slow)
  if (!own.length) return []
  const source = own.join('\n')
  const reply = await ask({ system: RULES, user: `Text:\n${source}\n\nLines:`, max: 220 })
  let found = parse(reply, source)
  // A second look keeps the list clean. What only mattered today would be in the way next month.
  if (found.length) {
    const kept = await ask({
      system: 'You decide what is worth keeping in the long memory about a person. You answer with numbers only.',
      user: `The person wrote:\n${source}\n\nPossible facts:\n${found.map((f, i) => `${i + 1}. ${f.kind}: ${f.fact}`).join('\n')}\n\nWhich of these are about the person themselves, or are their standing rule for every answer, and will still be true and useful in a new chat about something else next month? Leave out the task at hand, a choice between things in this chat, what other people want, and single events. Answer with the numbers only, such as: 1, 3. If there is none, answer: none`,
      max: 30,
    })
    const yes = new Set((String(kept || '').match(/\d+/g) || []).map(Number))
    found = found.filter((_, i) => yes.has(i + 1))
  }
  const saved = []
  const rules = own.filter(styled), busy = job(text)
  for (const { kind, fact } of found) {
    const known = list(file), key = place(kind, fact, known)
    let asked = false
    // "Keep the chart" and "use the names as in the file" are orders for the job at hand. They say nothing about the person.
    if (/^(?:style|preference|tool|goal|project|interest)$/.test(kind)) {
      const about = new Set(strip(fact)), from = own.map((s) => [strip(s).filter((w) => about.has(w)).length, s]).sort((a, b) => b[0] - a[0])[0]
      if (from?.[0] && !SELF.test(from[1]) && !styled(from[1]) && !FOREVER.test(from[1]) && !/\b(?:prefer|love|like|hate|dislike)\w*\b/i.test(from[1])) continue
    }
    if (kind === 'style' || kind === 'preference') {
      // The sentence this rule comes from decides how far it reaches.
      const about = new Set(strip(fact)), near = (kind === 'style' && rules.length ? rules : own).map((s) => [strip(s).filter((w) => about.has(w)).length, s]).sort((a, b) => b[0] - a[0])[0]
      const from = near?.[0] ? near[1] : source
      if (reach(from) === 'once') continue
      asked = EVERYWHERE.test(from) || LASTS.test(from)
      // An order beside a piece of work counts at once only when it says that it is for every chat.
      const far = busy && styled(from) && !EVERYWHERE.test(from) && !/\b(?:i|always)\b/i.test(from) ? 'maybe' : reach(from)
      // "Keep it short" may be meant for one answer. Said in two chats, it is a habit.
      if ((kind === 'style' || !SELF.test(from)) && far === 'maybe' && db.heard(key, session, file) < 2 && !known.some((m) => m.key === key)) continue
    }
    const before = known.find((m) => m.key.toLowerCase() === key.toLowerCase())
    if (before?.content === fact) continue
    // A text of several lines may be pasted. Who the person is changes only when they say so in one line.
    if (kind === 'name' && before && /\n/.test(String(text).trim())) continue
    // A preference that says less than the saved one adds nothing.
    if (before && !SINGLE.has(kind) && before.content.toLowerCase().includes(fact.toLowerCase())) continue
    const { id } = db.saveMemory({ scope: 'global', sessionId: session, key, content: fact, tags: asked ? 'about the user, for every chat' : 'about the user' }, file)
    saved.push({ id, kind, fact, before: before?.content })
  }
  return saved
}
function undo(items, file) {
  for (const x of items) {
    if (x.before === undefined) db.deleteMemory(x.id, file)
    else db.restore(x.id, x.before, file)
  }
}
const kindOf = (m) => m.key.slice(KEY.length).split(':')[0]
// Earlier versions also kept an order for one fixed answer or one fixed ending, which spoiled every chat after it.
const kept = (file) => list(file).filter((m) => !fixed(m.content) && !(EDGE.test(m.content) && QUOTED.test(m.content) && !/every chat/.test(m.tags) && !EVERYWHERE.test(m.content)))
// All that is known, for a question about the person, who they are first. The profile leaves the town out unless the question names it.
const facts = (file) => kept(file).filter((m) => kindOf(m) !== 'style').sort((a, b) => SINGLE.has(kindOf(b)) - SINGLE.has(kindOf(a))).map((m) => kindOf(m) + ': ' + m.content).join('; ').slice(0, 1500)
// A search with the name of the person who asks tells the web who that is, and the web knows nothing about them. A small model takes the name from the
// profile or from the folder of the Windows account. It stays where the person wants it searched, where the request itself holds it, and where a word
// follows that is not theirs: "Tim Cook" is somebody else, "Tim Leeds" is Tim, who lives there. "Admin" is nobody, and "mark scheme" is no Mark.
const NOBODY = /^(?:\d+|van|von|der|den|del|dos|bin|admin\w*|users?|owner|home|office|guest|tests?|default|public|windows|laptop|work|name|the|family|students?|gam(?:er|ing)|dell|lenovo|asus|acer)$/i
const WORDY = /^(?:mark|will|may|art|grace|rose|bill|jack|rob|pat|sue|frank|gene|drew|chase|hunter|mason|baker|cook|young|king|long|brown|green|white|black)$/
const WANTED = /\bmy (?:\w+ )?name\b|\b(?:google|look up|search for|find) me\b(?! (?:an?|the|some)\b)|\bknows? about me\b/i
// The web does not know the patient, the colleague or the friend either, and a full name tells it whose trouble this is. Such a name is written with
// capitals, behind such a word in small letters: "my student loan forgiveness" and "National Patient Safety Goals" hold none.
// shortcut: "for Anna Schulz" alone and "my patient anna schulz" are not seen, only the model could tell that this is nobody famous.
const KIN = /(?<!\p{L})(?:(?:[Mm]y|[Oo]ur)\s+(?:[\w-]+\s+){0,2}?(?:step|ex-)?(?:colleague|co-?worker|employee|boss|manager|student|pupil|tenant|roommate|wife|husband|fianc[ée]e?|girlfriend|boyfriend|son|daughter|child|mother|father|mom|mum|dad|brother|sister|uncle|aunt|cousin|nephew|niece|grand\p{Ll}+|friend|neighbou?r)(?:-in-law)?,?|((?:(?:[Mm]y|[Oo]ur|[Tt]he|an?|this)\s+(?:[\w-]+\s+){0,2}?)?patients?(?:['’]s)?(?:\s+name)?(?:\s+is)?[:,]?|Patient(?:\s+name)?:))\s+\(?(?:(?:named|called)\s+)?(?:(?:Mrs?|Ms|Miss|Dr|Prof)\.?\s+)*(\p{Lu}[\p{L}'’-]+)\s+((?:(?:\p{Lu}\.|van|von|der|den|de|del|della|di|da|dos|du|la|le|el|al|bin|ben|ter|ten|zu)\s+)*)(?!(?:Disease|Syndrome|Disorder|Infection|Failure|Cancer|American|Asian|African|Indian|European|Islander|Witness|Positive|Negative)\b)(\p{Lu}[\p{L}'’-]+(?:\s+\p{Lu}[\p{L}'’-]+)?)(?![\p{L}\d])/gu
// "My daughter Harry Potter party ideas" and "my mom, Apple Watch or Garmin" name nobody of theirs. Behind a name the sentence goes on.
const GOES = /^(?:['’]s?)?(?:\s*(?:[,.;:?!)]|$)|\s+(?:and|who|in|at|from|on|with|without|for|to|about|as|if|when|because|after|before|an?|is|was|has|had|have|does|did|can|could|should|will|would|may|might|must|needs?|wants?|likes?|loves?|hates?|takes?|got|gets?|lives?|works?|says?|said|asks?|asked|moved?|moves|turns?|turned|suffers?|seems?|feels?|plays?|just|still|also|now|today|hardly|never|always|often|\p{L}+(?:s|ed)\s+(?:an?|the|my|our|his|her|me|us|very|too|so|not|no))(?!\p{L}))/iu
// "Look up my new boss Karl Meier" wants it searched. Of "give my patient Tylenol Extra" and "get my friend Taylor Swift tickets" the name is the thing.
const SEEK = /\b(?:google|look up|find|locate|who (?:is|was)|search(?: the (?:web|internet))?(?: for)?|(?:information|info|news|anything|more|out) (?:about|on)|(?:number|address|profile|page|account|website|obituary) of)\s+$/i, HIM = /\b(?:google|look|search|find)\b[^.?!\n]{0,30}\b(?:him|her|them)\b(?!\s+(?:an?|some|the)\b)/i
const GIVES = /\b(?:gift|order|lend|pay|charge|buy|get|give|teach|show|send|bring|make|cook|offer|tell|prescribe)\s+$/i, WHAT = /\b(?:what|which|how (?:much|many))\b[^.?!\n]{0,40}\b(?:can|could|should|shall|do|would|may|might|must) (?:i|we) \w+\s+$/i
function strangers(query, before, ask) {
  const said = before + '\n' + ask
  for (const m of said.matchAll(KIN)) {
    const [all, sick, a, mid, b] = m, head = said.slice(0, m.index), after = said.slice(m.index + all.length), one = /^\s+an?\s/i.test(after)
    if (!one && GIVES.test(head) && !WHAT.test(head)) continue
    // "My patient is African American" says how he is, and "Tylenol PM or Advil" are things to choose from.
    if (/^\s+(?:or|vs\.?|versus)\b/i.test(after)) continue
    if (!sick && (!GOES.test(after) || (!one && SEEK.test(head)) || HIM.test(ask) || ask.split(`${a} ${mid}${b}`).slice(0, -1).some((s) => SEEK.test(s)))) continue
    const last = [...new Set([mid + b, b, b.split(/\s+/).at(-1)])].map((w) => w.replaceAll('.', '\\.').replace(/\s+/g, '\\s+')).join('|')
    query = query.replace(new RegExp(`["“]?(?<![\\p{L}\\d])(?:${a}[\\s._+-]*(?:${last})|(?:${last}),?\\s+${a})(?:['’]s)?(?![\\p{L}\\d])["”]?`, 'giu'), ' ')
  }
  return query.replace(/\s+/g, ' ').trim()
}
function nameless(query, ask = '', { file, account, before = '' } = {}) {
  query = strangers(String(query), before, String(ask))
  if (WANTED.test(ask) && !/\bwhat(?:['’]?s| is) my\b/i.test(ask)) return query
  let names = [], known = ''
  try { names.push(account ?? require('node:os').userInfo().username) } catch {}
  try { names.push(...list(file).filter((m) => kindOf(m) === 'name').map((m) => m.content)); known = facts(file) } catch {}
  const word = (n) => new RegExp(`(?<![\\p{L}\\d])${n}(?![\\p{L}\\d])`, 'iu')
  // A surname stands behind the first name of somebody else, so only a first name can be theirs.
  const first = new Set(names.map((n) => String(n).match(/[\p{L}\d]{3,}/u)?.[0].toLowerCase()))
  names = [...new Set(names.flatMap((n) => String(n).match(/[\p{L}\d]{3,}/gu) || []))].filter((n) => !NOBODY.test(n) && !word(n).test(ask))
  if (!names.length) return query
  const one = `(?:${names.join('|')})(?:['’]s)?`, theirs = new Set((known + ' ' + names.join(' ')).toLowerCase().match(/[\p{L}\d]+/gu))
  const other = (rest) => { const next = /^\s+(\p{Lu}[\p{L}\d]*)/u.exec(rest)?.[1]; return !!next && !theirs.has(next.toLowerCase()) }
  return query.replace(new RegExp(`(?<![\\p{L}\\d])${one}(?:[\\s._-]*${one})*(?![\\p{L}\\d])`, 'giu'), (hit, at, all) => (WORDY.test(hit) || (first.has(hit.toLowerCase()) && other(all.slice(at + hit.length))) ? hit : ' ')).replace(/\s+/g, ' ').trim()
}
// The short profile for a new chat: who they are and how they like answers, then what fits the question.
// Rules for answers are orders, so they stand apart from facts, which are only background.
function profile(question = '', { file, room = 1100 } = {}) {
  const all = kept(file)
  if (!all.length) return ''
  const asked = new Set(strip(question))
  const kind = kindOf
  const score = (m) => ({ name: 100, pronouns: 95, style: 97, preference: 90, job: 80, language: 75, field: 70, employer: 60, level: 55 })[kind(m)] || strip(m.content).filter((w) => asked.has(w)).length * 40
  const picked = all.map((m) => [score(m), m]).filter(([n]) => n > 0).sort((a, b) => b[0] - a[0])
  const lines = [], rules = []
  let size = 0
  for (const [, m] of picked) {
    const line = `- ${SINGLE.has(kind(m)) ? kind(m) + ': ' : ''}${m.content}`
    if (size + line.length > room) break
    ;(kind(m) === 'style' ? rules : lines).push(line)
    size += line.length + 1
  }
  return [
    rules.length && 'How the user wants every answer, said in earlier chats. Follow it unless the current message asks for something else:\n' + rules.join('\n'),
    lines.length && 'What the user told you about themselves in earlier chats. Use it only where it changes the answer, and do not bring it up otherwise:\n' + lines.join('\n'),
  ].filter(Boolean).join('\n')
}
// How the note reads for the person: "The user works in Lyon" becomes "you work in Lyon".
const IRREGULAR = { is: 'are', was: 'were', has: 'have', does: 'do', goes: 'go' }
const toYou = (fact) => fact.replace(/^The user(?:'s|’s)\b/, 'your').replace(/^The user (\w+)/, (_, v) => 'you ' + (IRREGULAR[v] || v.replace(/([^aeiou])ies$/, '$1y').replace(/(ss|sh|ch|x|z)es$/, '$1').replace(/([^s])s$/, '$1'))).replace(/\btheir\b/g, 'your').replace(/\bthemselves\b/g, 'yourself')
module.exports = { toYou, reach, learn, undo, profile, facts, nameless, list, own, sentences, parse, NAMED, PART, PASSING }
