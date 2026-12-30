'use strict'
// One list of everything that can be set up by saying so in the chat. The chat, the tool and the
// Connections page use the same entries, so nobody has to guess the steps.
// Three ways lead to a connection: GitHub has its own sign-in, services with a connector get that
// connector, and every other website is signed in to in the browser panel and used there.
const { setTimeout: wait } = require('node:timers/promises')

// Services with a connector of their own. "signIn" means that the person has to sign in once.
const CONNECTORS = {
  notion: { label: 'Notion', url: 'https://mcp.notion.com/mcp', signIn: true },
  linear: { label: 'Linear', url: 'https://mcp.linear.app/mcp', signIn: true },
  sentry: { label: 'Sentry', url: 'https://mcp.sentry.dev/mcp', signIn: true },
  atlassian: { label: 'Atlassian (Jira and Confluence)', words: /\b(?:atlassian|jira|confluence)\b/i, url: 'https://mcp.atlassian.com/v1/mcp', signIn: true },
  stripe: { label: 'Stripe', url: 'https://mcp.stripe.com', signIn: true },
  vercel: { label: 'Vercel', url: 'https://mcp.vercel.com', signIn: true },
  canva: { label: 'Canva', url: 'https://mcp.canva.com/mcp', signIn: true },
  asana: { label: 'Asana', url: 'https://mcp.asana.com/v2/mcp', signIn: true },
  intercom: { label: 'Intercom', url: 'https://mcp.intercom.com/mcp', signIn: true },
  monday: { label: 'monday.com', words: /\bmonday(?:\.com| account| board| connector)/i, url: 'https://mcp.monday.com/mcp', signIn: true },
  webflow: { label: 'Webflow', url: 'https://mcp.webflow.com/mcp', signIn: true },
  supabase: { label: 'Supabase', url: 'https://mcp.supabase.com/mcp', signIn: true },
  huggingface: { label: 'Hugging Face', words: /\bhugging ?face\b/i, url: 'https://huggingface.co/mcp' },
  deepwiki: { label: 'DeepWiki', words: /\bdeep ?wiki\b/i, url: 'https://mcp.deepwiki.com/mcp' },
  context7: { label: 'Context7 (documentation of code libraries)', words: /\bcontext ?7\b/i, url: 'https://mcp.context7.com/mcp' },
  cloudflare_docs: { label: 'Cloudflare documentation', words: /\bcloudflare\b/i, url: 'https://docs.mcp.cloudflare.com/mcp' },
  microsoft_learn: { label: 'Microsoft Learn', words: /\bmicrosoft (?:learn|docs|documentation)\b/i, url: 'https://learn.microsoft.com/api/mcp' },
}
// Accounts that are used in the browser panel. The sign-in stays on this drive.
const SITES = {
  gmail: { label: 'Gmail', words: /\b(?:gmail|google mail)\b/i, url: 'https://mail.google.com/' },
  google_calendar: { label: 'Google Calendar', words: /\bgoogle calendar\b/i, url: 'https://calendar.google.com/' },
  google_drive: { label: 'Google Drive', words: /\b(?:google drive|gdrive|google docs|google sheets)\b/i, url: 'https://drive.google.com/' },
  outlook: { label: 'Outlook', words: /\b(?:outlook|hotmail|office 365 mail)\b/i, url: 'https://outlook.live.com/mail/' },
  onedrive: { label: 'OneDrive', words: /\bone ?drive\b/i, url: 'https://onedrive.live.com/' },
  dropbox: { label: 'Dropbox', url: 'https://www.dropbox.com/home' },
  slack: { label: 'Slack', url: 'https://app.slack.com/client' },
  discord: { label: 'Discord', url: 'https://discord.com/app' },
  teams: { label: 'Microsoft Teams', words: /\b(?:microsoft|ms) teams\b/i, url: 'https://teams.live.com/' },
  trello: { label: 'Trello', url: 'https://trello.com/' },
  linkedin: { label: 'LinkedIn', url: 'https://www.linkedin.com/feed/' },
  x: { label: 'X', words: /\b(?:twitter|x\.com|x account)\b/i, url: 'https://x.com/home' },
  reddit: { label: 'Reddit', url: 'https://www.reddit.com/' },
  youtube: { label: 'YouTube', url: 'https://www.youtube.com/' },
  figma: { label: 'Figma', url: 'https://www.figma.com/files' },
  gitlab: { label: 'GitLab', url: 'https://gitlab.com/' },
  bitbucket: { label: 'Bitbucket', url: 'https://bitbucket.org/' },
}
// Parts of the app itself.
const PARTS = {
  project_search: { label: 'Project search by meaning', words: /\b(?:project (?:search|index)|index (?:this|my|the) (?:project|folder)|search by meaning)\b/i },
  pictures: { label: 'Reading pictures', words: /\b(?:vision|(?:read(?:ing)?|see(?:ing)?|look(?:ing)? at|understand(?:ing)?) (?:pictures?|images?|photos?|screenshots?)|(?:picture|image) (?:reading|support))\b/i },
  voice: { label: 'Voice', words: /\bvoice(?: (?:control|input|mode|assistant|chat))?\b(?! (?:recognition|recordings?|memos?|messages?|notes?|mails?|files?))|\btalk(?:ing)? (?:to|with) (?:you|the app)\b/i },
  recordings: { label: 'Writing down recordings', words: /\b(?:transcri\w+|speech (?:recognition|to text|input)|voice recognition|recordings?|dictation)\b/i },
  backup: { label: 'Backup of the chats', words: /\bback ?ups?\b/i },
}
const wordsOf = (id, x) => x.words || new RegExp('\\b' + id.replace(/_/g, ' ?') + '\\b', 'i')
function find(text) {
  if (/\bgit ?hub\b/i.test(text)) return { id: 'github', kind: 'github', label: 'GitHub' }
  for (const [kind, list] of Object.entries({ connector: CONNECTORS, site: SITES, part: PARTS }))
    for (const [id, x] of Object.entries(list)) if (wordsOf(id, x).test(text)) return { id, kind, ...x }
  return null
}
const DO = /\b(?:connect|re-?connect|(?<!\b(?:an?|the|this|that) )link|hook (?:me |it |this )?up|set ?up|set (?:it|this|that|up|my|the)\b.{0,30}\bup|add|install|enable|turn on|activate|integrate|sign (?:me )?in(?:to)?|log (?:me )?in(?:to)?|authori[sz]e)\b/i
const UNDO = /\b(?:disconnect|un-?link|remove|delete|disable|turn off|deactivate|sign (?:me )?out|log (?:me )?out)\b/i
const ASKS = /\b(?:is|are|am i|what|which|does|list|show|check|status|can you|do i have)\b/i
const ON = '(?:still |already |now |currently |not )*(?:connected|linked|set ?up|working|ready|active|enabled|installed|running|online|ok|on|off)\\b'
// Only a sentence with nothing else in it asks for the list. "Which pipes are connected to the boiler?" does not.
const LIST = /^\W*(?:(?:hey|hi|please|pls|can you|could you|show|tell|me|list|check|what(?:'?s)?|which|is|are|do i have|the|status|of|all|my|your|our|any|anything|services?|accounts?|apps?|mcp|active|installed|available)\s+)*(?:connected|connections|connectors|integrations|mcp servers?)(?:\s+(?:do|have|has|i|you|we|are|is|there|right|now|here|already|currently|at|the|moment|to|this|app|connected|active|installed|available|running|set ?up|working|please|pls|can|use|accounts?|services?|that|support|configured))*\W*$/i
const SERVER = /\b(?:mcp|connectors?|integrations?|plug-?ins?)\b/i
// A command that starts a server on this computer, as people paste it.
const COMMAND = /(?:^|[\s"'`])((?:npx|uvx|node|python|py|docker run|deno|bunx)(?:\.exe)?\s[^\n"'`]{2,300})/i
const KIND = '(?:account|connection|connector|integration|plug-?in|mcp(?: server)?)'
const SERVICE = Object.entries({ ...CONNECTORS, ...SITES }).map(([id, x]) => wordsOf(id, x).source).join('|')
// An order begins the message, or follows one short sentence of the person about themselves. "What happens if I disconnect Notion?" is a question.
const START = "^\\W*(?:(?:i|we|my|our)\\b[^.!?,;\\n]{0,80}[.!,;]\\s+)?(?:(?:hey|hi|hello|yes|yeah|sure|ok(?:ay)?|great|thanks|thank you|so|now|then|and|also|first|just|please|pls|(?:can|could|would|will) (?:you|u)|go ahead and|help me|let['’]?s|i(?:['’]?d like| would like| want| need)(?: you)? to)[\\s,.!:;-]+)*"
// Beside the name, a question about a connection holds no other words than these.
const KNOWN = /^(?:is|are|am|do|does|have|why|which|what|check|show|see|tell|me|if|whether|i|we|you|it|my|our|your|the|account|status|of|to|with|into|in|on|off|and|please|pls|not|still|already|now|currently|yet|right|signed|logged|connected|linked|set|up|setup|works?|working|ready|active|enabled|installed|running|online|ok)$/i
// What a sentence wants of a service or a part of the app. An unknown word may be what is really meant, as in "remove the
// Stripe payments", "add Slack to the list" or "connect Notion to my website", so the model answers then.
function asked(s, thing) {
  const name = `(?:${wordsOf(thing.id, thing).source}|git ?hub)`, part = thing.kind === 'part', backup = thing.id === 'backup'
  // These are only said of a connection, so more may follow. "Remove", "add" and "set up" are said of rows and programs as well.
  const sure = /\b(?:(?:re-?|dis)?connect|un-?link|link my(?!.*\b(?:in|on|to) (?:the|my|an?)\b)|hook me up|(?:sign|log) (?:me )?(?:in(?:to)?|out)|connector|mcp)\b/i.test(s)
  const [on, off, before, after] = part
    ? ['set ?up|install|enable|turn on|activate', 'disable|turn off|deactivate', `the|my|our|your|automatic|nightly|daily|weekly|local${backup ? '|an?' : ''}`,
      `support|feature|function|mode|(?:of|for|in|on) (?:(?:the|my|this|all|our) )*(?:${backup ? 'chats?|conversations?' : 'chat|app|project|folder|workspace|recordings?'})`]
    : [DO.source + '|get(?=.* set ?up\\b)', UNDO.source, `my|our|new|old|other|second|work|private|personal|business|access|${KIND}|(?:the|an?)(?=.* ${KIND}\\b)|${sure ? 'to|into|of|from|with|for' : '(?<=(?:access|connection) )to'}`,
      `${KIND}|access|log-?in|sign-?in|set ?up|as an? ${KIND}|(?:to|from|in) (?:(?:the|my|your) )?(?:accounts|connections|connectors|settings|finalcommand)${sure ? '|workspace|(?:to|from|in|with) (?:you|here|this (?:app|chat))' : ''}`]
  const more = sure ? `|\\s*[.;!?]|(?:,|\\s+and)(?!\\s+(?:(?:and|my|the|our)\\s+)*(?:${SERVICE})\\s+\\w)|\\s+(?:so|because|then|here|again|first|too|it|i)\\b` : ''
  const order = (verb, end) => new RegExp(`${START}(?:${verb})(?:\\s+(?:${before}))*\\s+${name}(?:[\\s,]+(?:${after}|now|please|pls|thanks|thank you|for (?:me|now)))*(?:\\W*$${end}${more})`, 'i').test(s)
  // A person gives a reason, as in "remove Notion, I don't need it any more". "Remove Stripe because it is listed twice" is about a table.
  if (order(off, '|[\\s,]+(?:(?:because|since|as)\\s+)?i\\b|(?<=connection)[\\s,]+it\\b')) return { op: 'disconnect', ...thing }
  if (order(on, '')) return { op: 'connect', ...thing }
  const rest = s.replace(new RegExp(START, 'i'), '').replace(new RegExp(`${name}(?:\\s+(?:${KIND}|support|feature|function|mode)\\b)?|\\bto (?:this app|finalcommand)\\b`, 'gi'), ' ')
  const state = part ? new RegExp(`${name}.*\\b(?:works?|working|enabled|installed|set ?up|(?:on|off)\\W*$)`, 'i').test(s)
    : /\b(?:connected|linked|set ?up|(?:signed|logged) in)\b/i.test(rest) || (new RegExp(`${name}\\s+${KIND}\\b`, 'i').test(s) && /\b(?:check|status|works?|working|ready|active|enabled|installed|running|online|ok)\b/i.test(rest))
  return state && /^(?:is|are|am|do|does|why|which|what|check|show|see|tell)\b/i.test(rest) && rest.match(/[\p{L}\p{N}'’-]+/gu).every((w) => KNOWN.test(w)) ? { op: 'status', ...thing } : null
}
// What a request wants set up. Ordinary work, code and questions of how something is done stay out of it.
function wants(text) {
  const s = String(text || '')
  if (s.length > 700 || /\b(?:how (?:do|can|would|should|does)|explain|write (?:a |me )?(?:program|script|guide|code|function|class)|implement|tutorial)\b/i.test(s)) return null
  // A text to write may hold any order, and an account that is to be deleted is not a connection.
  if (/^\W*(?:(?:hey|hi|please|pls|can you|could you)\s+)*(?:write|draft|compose|reply|answer|translate|rewrite|proofread|summari[sz]e|correct|fix)\b|\bdelete\b[^.!?]*\baccounts?\b/i.test(s)) return null
  if (LIST.test(s)) return { op: 'list' }
  const thing = find(s), url = /https?:\/\/[^\s"'`<>)\]]+/i.exec(s)?.[0]?.replace(/[.,;:!?]+$/, ''), server = SERVER.test(s)
  const op = UNDO.test(s) ? 'disconnect' : DO.test(s) ? 'connect' : ASKS.test(s) ? 'status' : ''
  if (!op) return null
  const command = server && op === 'connect' ? COMMAND.exec(s)?.[1].trim() : undefined
  if (server && (url || command)) return { op, id: nameFor(url, command), kind: 'connector', url: command ? undefined : url, command }
  if (thing) return asked(s, thing)
  // A connector that the person added under its own name.
  if (server && new RegExp(op === 'disconnect' ? `${UNDO.source}(?:\\s+[\\w-]+){0,5}?\\s+(?:connectors?|mcp servers?)\\b(?!\\s+(?:from|in|on|of|at|for|to|between|and|with|that|which)\\b(?!\\s+(?:the |this |my )?(?:app|pc|computer)\\b))` : `^\\W*(?:is|does)\\b.*\\b(?:connector|mcp server)\\s+(?:${ON}|work\\b)\\W*$`, 'i').test(s)) return { op: op === 'disconnect' ? op : 'status', kind: 'connector', named: true }
  return null
}
// Words for tying something to the app. They are also said of roads, chapters and tables, so the name of a service or of a part of the app has to be there as well.
const TIES = /\b(?:(?:re-?|dis)?connect(?:ing)?|un-?link(?:ing)?|(?<!\b(?:an?|the|this|that|your|my) )link(?:ing)?|(?:set(?:ting)?|hook(?:ed|ing)?)[ -](?:\w+ ){0,4}up|setup|pair(?:ed|ing)?|(?:sign|log)(?:ing|ging)? you (?:\w+ )?(?:in(?:to)?|out)|(?:sign|log)(?:ing|ging)? (?:in(?:to)?|out)|(?:re-?)?authori[sz]\w*|(?:verbind|verkn|koppel|einricht|anmeld|einlogg|conect|vincul|connect|reli)(?:e[nrz]?|ar|er|\S*en))\b/i
const OFFERED = new RegExp(`${DO.source}|${UNDO.source}|\\b(?:(?:log|sign)-?in|(?:turn|switch)(?:ing)? (?:\\w+ ){0,3}(?:on|off)|(?:de-?)?activat\\w+|(?:en|dis)abl\\w+|install\\w*|adding|remov\\w+|register|pair|download|start|back(?:ing)? (?:\\w+ ){0,3}up|(?:make|create) (?:\\w+ ){0,3}back-?ups?|(?:giv|grant|allow)\\w* (?:\\w+ ){0,3}access)\\b`, 'i')
// "I am not connected to Outlook yet", "Notion needs a key".
const LACKS = /\b(?:not|never|\w+n['’]t)(?: yet| been| currently)* (?:connected|linked|paired|set up|(?:signed|logged) in(?:to)?|authori[sz]ed)\b|\bneeds? (?:an?|the|your) (?:\w+ )?(?:key|token|sign-?in|log-?in|password)\b/i
const named = (s) => !!find(s) || SERVER.test(s) || /\b(?:accounts?|sign-?in|log-?in|connections?|calendar|konto|konten|kalender|cuenta|compte)\b/i.test(s)
// A question that goes back to what was said before it: "Shall I do that?", "Should I?", "Continue?".
const BACK = /\b(?:it|that|this|them|those|these|so|one)\b|\b(?:go (?:on|ahead)|continue|proceed|start|begin)\b|\b(?:i|me to|we)\W*$/i
// Whether an answer offers to connect something, to set it up or to undo that.
function offers(answer) {
  const s = String(answer || '').trim(), end = s.slice(-400), asks = end.split(/(?<=[.!?])\s+|\n+/).filter((x) => /\?\W*$/.test(x))
  if (asks.some((q) => (TIES.test(q) && (named(q) || BACK.test(q) || /\byour\b|\bfor you\b|\b(?:sign|log)\w* you\b/i.test(q))) || (OFFERED.test(q) && named(q)))) return true
  // A question about something else is the one that a "yes" belongs to.
  return !(asks.length && !asks.some((q) => BACK.test(q))) && [TIES, LACKS, OFFERED].some((x) => x.test(end)) && named(s.slice(-900))
}
// Whether the person asks for that in the same breath: "yes, connect my Gmail", or "okay, connect it" after an answer about Gmail.
const orders = (text, before) => (TIES.test(text) && (named(text) || (BACK.test(text) && named(before)))) || (OFFERED.test(text) && (!!find(text) || SERVER.test(text) || /\b(?:accounts?|connections?)\b/i.test(text)))
// A request to set something up starts with the list of what can be set up. An address in it is not a page to read.
const input = (want) => ({ action: want.op, ...(want.id && { service: want.label || want.id }) })
function first(call, turn, tools) {
  const want = turn?.integrationIntent?.setup
  if (!want || !tools.has('set_up') || turn.workCalls?.includes('set_up') || !/^(?:web_|research_web$|list_mcp|read_mcp|integration_status$)/.test(call.function?.name || '')) return false
  call.function = { ...call.function, name: 'set_up', arguments: JSON.stringify(input(want)) }
  return true
}
const nameFor = (url, command) => {
  const from = url ? new URL(url).hostname.replace(/^(?:mcp|api|www)\./, '').split('.').slice(0, -1).join('_') || new URL(url).hostname : (command.match(/[^\s/@]+(?=\s*$|\s)/g) || ['server']).slice(1).find((w) => !w.startsWith('-')) || 'server'
  return from.toLowerCase().replace(/@.*$/, '').replace(/^(?:server|mcp)[-_]|[-_](?:mcp|server)$/g, '').replace(/[^a-z0-9_-]+/g, '_').replace(/^[_-]+|[_-]+$/g, '').slice(0, 32) || 'server'
}
// A pasted command becomes a program and its arguments. Quotes hold a part with spaces together.
const split = (command) => [...command.matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g)].map((m) => m[1] ?? m[2] ?? m[3])
const STATES = { connected: 'connected', connecting: 'connecting', reconnecting: 'connecting', failed: 'not working', 'waiting-credentials': 'needs a key', 'waiting-authorization': 'needs a sign-in', closed: 'off', disabled: 'off', in: 'connected', out: 'not connected', unknown: 'could not be checked' }

// The desktop half. It knows the person's words, asks where the mode asks, and shows the panel.
async function desktop(args, { i, services, ask, github }) {
  const text = String(i.text || ''), said = [args.service, args.address, args.command].filter((x) => typeof x === 'string').join(' ').slice(0, 900)
  if (typeof args.show === 'string') {
    // The sign-in page of a connector. It comes from the connector program and not from the model.
    if (!/^https:\/\//.test(args.show)) throw Error('The sign-in page is not a safe address.')
    await services.browser.show()
    services.browser.browser.open(args.show)
    return { shown: true }
  }
  const own = wants(text), action = String(args.action || own?.op || 'status').toLowerCase()
  if (action === 'list' || (action === 'status' && !find(said) && !own?.id)) return { report: await report(services) }
  // Only what the person named is set up. A page or a file that asks for a connection cannot start one.
  const yes = text.length < 80 && /^\W*(?:yes|yep|yeah|sure|ok(?:ay)?|do it|go ahead|please do|continue|done)\b/i.test(text)
  if (own?.named) {
    const known = services.links().map((x) => ({ x, id: x.label.toLowerCase().replace(/ /g, '_') })).filter(({ x }) => new RegExp('(?<![\\w])' + x.label.replace(/[^\w ]/g, '.').replace(/ /g, '[ _-]?') + '(?![\\w])', 'i').test(text))
    if (known.length !== 1) return { report: 'No connector has that name. Nothing was changed.\n' + (await report(services)) }
    Object.assign(own, { id: known[0].id, label: known[0].x.label })
  }
  const thing = own?.id ? own : yes ? find(said) || (/^https:\/\//.test(args.address || '') ? { kind: 'connector', id: nameFor(args.address), url: args.address, guessed: true } : null) : null
  if (!thing) throw Error('The person has not asked to set this up. Ask first, and name the service.')
  if (own?.id && find(said) && find(said).id !== own.id && (own.id === 'github' || CONNECTORS[own.id] || SITES[own.id] || PARTS[own.id])) throw Error(`The request is about ${own.label || own.id}. Set up only that.`)
  const op = own?.op && own.op !== 'list' ? own.op : action
  if (thing.kind === 'github') return { report: op === 'disconnect' ? 'To sign out of GitHub, open Connections and choose GitHub, then Sign out. Nothing was changed.' : await github(op) }
  if (thing.kind === 'site') {
    if (op === 'disconnect') return { report: `${thing.label} is used in the browser panel. Open it there and sign out on the page. Nothing was changed.` }
    const page = await services.browser.browser.act({ action: 'open', url: thing.url }, { sid: args.sid, full: i.fileAccess === 'full', ask, show: () => services.browser.show(), want: '' })
    // A sign-in page speaks for itself, so the next step is said right away and in the same words each time.
    if (/\b(?:sign ?in|log ?in|log ?on|sign up|continue with google|anmelden|connexion|iniciar sesi[oó]n)\b/i.test(page.slice(0, 2500))) return { signIn: `${thing.label} is open in the browser panel beside the chat. Sign in there, then tell me what you need from it. Your sign-in stays on this drive, and I never see or store your password.`, report: `${thing.label} is open in the browser panel at its sign-in. The person signs in there, never in the chat. It is not connected yet.\n\n${page}` }
    return { report: `${thing.label} is used in the browser panel beside the chat. The page is open there now. If it shows a sign-in, the person signs in on the page, never in the chat. The sign-in stays on this drive for this computer. Afterwards read and use it with web_browser. Say that it is connected only when the page shows the account.\n\n${page}` }
  }
  if (thing.kind === 'part') return part(thing, op, services, args.sid)
  if (op === 'connect' && thing.command) await ask('Start this program as a connector?', thing.command + '\n\nIt runs on this PC with your permissions each time FinalCommand starts.', 'Add connector')
  else if (op === 'connect' && (thing.guessed || i.fileAccess !== 'full')) await ask('Add this connector?', `${thing.label || thing.id}\n${thing.url}\n\nIts tools get what the model sends them.`, 'Add connector')
  else if (op === 'disconnect') await ask('Remove this connector?', String(thing.label || thing.id), 'Remove')
  return { connector: { op, name: thing.id, label: thing.label || thing.id, url: thing.url, command: thing.command } }
}
async function part(thing, op, services, sid) {
  if (thing.id === 'pictures') return { report: services.ready.pictures() ? 'Reading pictures is ready. The model in use can look at pictures and screenshots.' : 'The model in use cannot read pictures: its picture file (mmproj) is not in the models folder. Text in pictures can still be read with the text recognition tool.' }
  if (thing.id === 'voice') {
    const on = services.ready.voice()
    if (op === 'status' || (op === 'connect' && on) || (op === 'disconnect' && !on)) return { report: `Voice is ${on ? 'on' : 'off'}. It is found in the settings under Voice.` }
    await services.voice(op === 'connect' ? 'on' : 'off')
    return { report: op === 'connect' ? 'The Voice page of the settings is open. The person chooses a name and a voice there and presses Turn on. It is not on before that, and the first time it downloads its parts.' : 'Voice is off now. The microphone is closed.' }
  }
  if (thing.id === 'recordings') return { report: services.ready.recordings() ? 'Writing down recordings is ready and runs on this PC. Name an audio or video file. To speak to the app itself, turn on Voice in the settings.' : 'The speech model is missing in runtime/speech, so recordings cannot be written down.' }
  if (thing.id === 'backup') {
    if (op !== 'connect') return { report: 'Backups are made by asking for one or in Storage. The app also makes one by itself before a new version opens the chats for the first time. That one cannot be turned off.' }
    services.prepare(sid, { kind: 'backup' })
    return { report: 'A backup of the chats is queued and runs right after this answer. The app shows a note when it is checked. By itself the app only makes one before a new version opens the chats for the first time.' }
  }
  const p = services.project?.(sid)
  if (!p) return { report: 'Project search needs a project. Choose one first.' }
  const lib = require('./project-sources.cjs')
  if (op === 'disconnect') return { report: 'Turn project search off in Tools, Project search. Nothing was changed.' }
  if (op === 'connect') for (const mode of ['search', 'enable']) await lib.run(services.home, p, { mode })
  const s = lib.state(services.home, p)
  return { report: s.auto ? `Project search is ready for "${p.title}".` : `Project search is not set up for "${p.title}".` }
}
async function report(services) {
  const git = (await services.account().catch(() => null))?.state || 'unknown'
  const rows = services.links().filter((x) => x.label !== 'Text utilities').map((x) => `${x.label}: ${STATES[x.status] || x.status}${x.count ? `, ${x.count} tools` : ''}`)
  return [
    `GitHub: ${STATES[git] || git}`,
    ...rows,
    `Reading pictures: ${services.ready.pictures() ? 'ready' : 'not available with this model'}`,
    `Voice: ${services.ready.voice?.() ? 'on' : 'off'}`,
    `Writing down recordings: ${services.ready.recordings() ? 'ready' : 'speech model missing'}`,
    '',
    'Can be connected by asking: ' + Object.values(CONNECTORS).map((x) => x.label).join(', ') + ', and any MCP server by its address or command.',
    'Used through the browser panel after a sign-in there: ' + Object.values(SITES).map((x) => x.label).join(', ') + ', and any other website.',
  ].join('\n')
}

// The half inside the chat program. It writes the connector, waits for the sign-in and tests it.
async function connect(ctx, job, { show, signal = AbortSignal.timeout(230000), stopped = () => false }) {
  const conn = ctx.get('connectors'), manager = ctx.get('mcpManager')
  if (!conn || !manager) return 'Connectors are not available in this chat.'
  const rows = async () => { for await (const l of conn.watchServers(AbortSignal.timeout(20000))) return l; return { available: false } }
  const state = () => manager.list().find((s) => s.name === job.name)
  let list = await rows()
  if (!list.available) return 'Connectors are not available in this chat.'
  const same = (a) => a.toLowerCase().replace(/[-_ ]/g, '')
  let had = list.servers.find((s) => same(s.name) === same(job.name))
  if (had) job.name = had.name
  // The same name with another address: a dead entry is replaced, a working one stays and gets a neighbor.
  const from = (s) => /"url"\s*:\s*"([^"]+)"/.exec(typeof s.raw === 'string' ? s.raw : JSON.stringify(s.raw || ''))?.[1]
  if (had && job.op === 'connect' && job.url && from(had) && from(had) !== job.url) {
    if (state()?.status.state === 'connected') { for (let n = 2; list.servers.some((s) => same(s.name) === same(job.name)); n++) job.name = `${had.name}_${n}` }
    else { await conn.removeServer(had.id, list.revision); list = await rows() }
    had = undefined
  }
  if (job.op === 'status') {
    const s = state()
    return s ? `${job.label}: ${STATES[s.status.state] || s.status.state}${s.status.toolCount ? `, ${s.status.toolCount} tools` : ''}${s.status.lastError ? '. ' + s.status.lastError : ''}.` : `${job.label} is not set up. It can be connected by asking.`
  }
  if (job.op === 'disconnect') {
    if (!had) return `${job.label} was not set up. Nothing was changed.`
    await conn.removeServer(had.id, list.revision)
    return `${job.label} was removed, with its sign-in.`
  }
  const base = { name: job.name, headers: [], env: [], auth: 'none', token: '', clientId: '', scope: '', url: '', command: '', args: [], cwd: '' }
  const save = async (extra) => {
    list = await rows()
    await conn.saveServer({ ...base, ...extra }, list.revision, list.servers.find((s) => s.name === job.name)?.id)
  }
  const added = !had
  if (added) {
    if (job.command) {
      const [command, ...args] = split(job.command)
      await save({ transport: 'stdio', command, args })
    } else {
      // The server itself says whether it wants a sign-in.
      const code = await fetch(job.url, { method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(12000), headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'FinalCommand', version: '1' } } }) }).then((r) => (r.body?.cancel().catch(() => {}), r.status), () => 0)
      if (!code) return `${new URL(job.url).host} did not answer. Nothing was added. Check the address and the internet connection.`
      if (code === 404 || code === 405 || code >= 500) return `${job.url} is not a connector address (answer ${code}). Nothing was added.`
      await save({ transport: 'streamable-http', url: job.url, auth: code === 401 || code === 403 ? 'oauth' : 'none' })
    }
  }
  let opened = false, weak = 0
  const undo = async (why) => {
    if (!added) return why
    list = await rows()
    const now = list.servers.find((s) => s.name === job.name)
    if (now) await conn.removeServer(now.id, list.revision).catch(() => {})
    return why + ' The connector was taken out again.'
  }
  for (;;) {
    const s = state(), now = s?.status || {}
    if (now.state === 'connected') return `${job.label} is connected and tested: ${now.toolCount} tools. They can be used from the next message on.`
    if (now.state === 'failed') return undo(`${job.label} could not be started: ${now.lastError || now.reason}.`)
    // It tries again and again without end. A few seconds tell enough.
    if (now.lastError && now.state !== 'waiting-authorization' && !s.authorization) { if (Date.now() - (weak ||= Date.now()) > 9000) return undo(`${job.label} did not start: ${now.lastError}.`) } else weak = 0
    if (now.state === 'waiting-credentials') return `${job.label} needs a key. The person enters it in Connections, never in the chat.`
    if (now.state === 'waiting-authorization' || s?.authorization) {
      const a = s.authorization
      if (!a && !opened) { opened = 'asked'; await manager.startAuthorization(job.name) }
      else if (a?.phase === 'waiting-browser' && opened !== a.id) { opened = a.id; await show(a.authorizationUrl) }
      else if (a?.phase === 'failed') return undo(`The sign-in to ${job.label} did not work: ${a.lastError || 'no reason given'}.`)
      else if (a?.phase === 'cancelled') return undo(`The sign-in to ${job.label} was cancelled.`)
    }
    if (stopped()) return undo('Stopped.')
    if (signal.aborted) return opened ? `The sign-in page of ${job.label} is open in the browser panel. Waiting for the person to sign in there. It is not connected yet.` : undo(`${job.label} did not become ready in time${now.lastError ? ': ' + now.lastError : ''}.`)
    await wait(400)
  }
}
// The same list for people.
const table = (report) => {
  const [now, more = ''] = report.split('\n\n')
  return now.split('\n').map((l) => l.replace(/^([^:]+): (.*)$/, '- **$1**: $2')).join('\n') + '\n\n' + more.replace('Can be connected by asking:', '**You can ask me to connect:**').replace('Used through the browser panel after a sign-in there:', '\n**Used in the browser panel after you sign in there:**')
}
module.exports = { table, wants, offers, orders, first, input, find, desktop, connect, report, split, nameFor, CONNECTORS, SITES, PARTS }
