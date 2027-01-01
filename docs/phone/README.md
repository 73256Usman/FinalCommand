# The phone page

FinalCommand on the person's own iPhone, as a private page. The model, the chats and the files stay on the PC. The page
exists only inside the person's private network (Tailscale), and it opens with Face ID.

## The way in

1. **The private network.** Tailscale Serve brings the phone to the door, which listens on 127.0.0.1 only. It uses port
   7443, because the public variant of Tailscale (Funnel) only knows 443, 8443 and 10000. So the page cannot become public
   by mistake, and a request that is marked as public is refused all the same.
2. **The right account and the right phone.** Tailscale adds the name of the account and the address of the device to every
   request. Both have to fit to the list of paired phones. A program on the PC could make them up, so they only decide who
   may knock.
3. **Face ID.** A passkey opens the page, and nothing else does. The PC keeps only the half that checks. The page locks after
   five minutes without a touch, and after twelve hours in any case.

Every request that does not fit gets the same answer, "Nothing is here.", and a line in `phone.jsonl` in the log folder.
What was written is never logged.

## Setting it up

Settings, Phone leads through five steps, and each of them gets its tick by itself.

1. **Tailscale on the PC.** The app looks whether it is there and signed in, and says what is missing.
2. **An address.** The name of the PC in the private network becomes part of a public list, as with every sealed website.
   So the page opens only after the person has agreed to this name, and closes again when it changes. Tailscale asks for one
   yes on its own website when sealed pages are used for the first time. Its page there also offers Funnel and has it
   switched on already. The app says that it should be switched off, because nothing here needs it.
3. **Tailscale on the iPhone,** with a code that leads to the App Store.
4. **Connecting the iPhone.** The PC shows a code that works for one phone and for two minutes. The iPhone makes its passkey
   with Face ID, both screens show the same number, and nothing counts before somebody presses Allow at the PC.
5. **The Home Screen.**

`tailscale serve` runs only as long as the app does. When the app ends, however it ends, the page is gone from the network.
The app changes no setting of Tailscale and never reads its keys.

## What a phone may do

The list is in `app/phone/acts.cjs`. What is not in it does not exist for a phone.

| From the phone | Only at the PC |
| --- | --- |
| Read chats, write messages and send photos along | Full access |
| Take back a message that still waits | A terminal, and settings that protect or run the PC |
| Start and stop jobs in Ask or Auto | Sign-ins, stored passwords and connected services |
| Allow one step with Face ID, or turn it down | The folder of FinalCommand, with the chats and settings in it |
| Answer a question of the model | Steps that the phone cannot show whole |
| Choose the model and how long it thinks | The screen, the mouse and the keyboard of the PC |
| Sign this phone out | Pairing a phone |

## The yes before a step

In Ask, and in Auto before anything risky, the PC waits for a yes. The window shows the question, and so does the phone. The
first answer counts, and the card on the other side goes away. If somebody at the PC was faster, the phone says so, or the card
would vanish without a word.

- **The whole step.** The phone shows the command, the script or the text of the file word for word. For a command that starts
  a script, it shows what stands in the script too. The PC compares the question with the step that the engine has written
  down. Where the two differ, only the PC may say yes.
- **What it can do.** A step that deletes, installs or sends something says so, and so does one that uses the internet, reaches
  outside the project or touches a file with keys. The signs are in `signs.cjs`. Such a list has gaps. What protects is that
  the person reads the step and gives the yes with their face.
- **One yes, one step.** Face ID is asked anew each time. The yes fits only to this phone, this chat, this step and what the
  phone has shown of it. It counts once and for two minutes. Before the step runs, the PC looks again whether anything changed.
- **What stays at the PC** is in `may.cjs`, and the card gives the reason. From the phone the person can still turn such a
  step down. In a chat with Full access the phone gives no yes and no answer.
- **A no** needs no Face ID, only the open page. It ends the job, as at the PC.
- **Questions of the model** can be answered with a tap or in own words. Questions from windows of the app itself are only told.

## The page

`page/` is plain text, styles and scripts. Nothing in it comes from elsewhere, and the rules that the door sends along
(`Content-Security-Policy`) forbid it. Whatever stands in a chat becomes text and never a part of the page, so an answer
of the model or a file cannot bring in a script or a picture. The only pictures are the photos of the messages, and the page
gets them from the door and from nowhere else. Links lead out only with a tap, and only to the web or to mail.

- **Live answers.** `api/chat` stays open and sends one line of JSON for each small change. An empty line comes every 15
  seconds, so the page knows when the way is gone. It asks again by itself then. While a finger rests on the chat, nothing
  new is drawn for a moment, so a tap meets what the person sees.
- **Messages.** Each one carries a number that the page makes. The page sends it again when the answer got lost, and the
  engine takes a number only once. While a job runs, a message waits at the PC, and "Take back" fetches it from there.
- **Photos.** The camera in the message box opens what iOS offers for a picture: its camera and its photos. The page draws
  each one anew before it is sent, smaller and upright. So the place where it was taken, the time and the name of the file
  never leave the phone. The PC takes up to eight in one message, and only as JPEG. A photo is large, so this is the only
  request that may have 24 MB and four minutes, and the door looks at the sign-in first. Of the photos in a chat the phone
  gets small copies, each one when it comes into sight. It names the chat and the message, never the photo itself, so it
  cannot ask for one of another chat. The camera is only there when the PC has the part of the model that looks at pictures.
- **The lock.** The page covers itself in the background and locks after five minutes without a touch. Then every chat leaves
  the screen and the memory. Only what the person has typed, taken or chosen and not sent yet waits for the next Face ID. The
  small picture among the open apps of the iPhone still shows the chat, because iOS takes it before the page hears that it
  went into the background. No page can change that.
- **The keyboard.** iOS lays it over the page and tells how much of the page can still be seen. The head, the chat and the
  message box then share that part, and they go there together with the keyboard. Safari would push the whole page up as well,
  so the page takes the tap on the message box itself, and a finger always finds something else to move. Safari may also make
  the page smaller by itself. So the page remembers how tall it is without a keyboard, and only what can be seen counts. On its
  side the phone leaves about 110 points above the keyboard. The page then shows only the newest line and a box of one line, or
  the search and what it finds. The message box is one row on such a wide and low screen, also without a keyboard.
  With several tabs open Safari shows them in a row of their own, and then only 26 points are left. It even says 17. The box
  gives up its edges there, so that its one line and the button that sends still fit.
  A keyboard from outside brings only a narrow bar at the lower edge. iOS often says nothing about it, so on the Home Screen the
  page makes room for it by itself.
- **A turned phone.** Every line gets longer or shorter, and iOS moves the lines by itself for a moment. For one second, or until a
  finger comes, that does not count as the person moving. Whoever was at the end of the chat stays at the end. Whoever was reading
  further up keeps the same lines below the head. iOS tells the page about the turn only when it is over, so the page looks at its
  own width.
- **The upper edge.** Nothing is fixed to the whole screen, because Safari paints the space behind its bars in the colour of
  whatever was last fixed there. On the Home Screen iOS blurs the place under the clock, and a part of the title with it. A
  strip in the colour of the page prevents that. iOS only heeds it when it is as wide as the screen and more than 10 points
  high. It makes way for a sheet, which darkens this place too.
- **What stays on the phone.** The empty page (`worker.js` keeps it, so it opens without the PC too), one half of the sign-in
  until the page closes, and two settings: Chat or Work, and Ask or Auto. No chat, no name of a chat, no photo, no password.
  "Sign out this iPhone" removes all of it.
- **A new version.** Every answer names the version of the page on the PC. When it is another one, the page throws away what
  it kept and loads itself once an hour at most, but never while somebody writes or while words or photos wait that were not
  sent. The page must not name its scripts in advance (`modulepreload`): Safari takes those out of its memory when a page
  loads anew, so old scripts would run next to new ones.

## Within reach

`app/stay.cjs` keeps the PC and the app there while nobody sits in front of them.

- **Awake during a job.** The PC does not fall asleep while something runs, with a phone or without one. With a connected
  phone it also stays awake while the page is open, and for half an hour after a job or the last look at the page. So there is
  time to read the answer and to write again. The screen may go dark. A switch keeps the PC awake all the time, as long as it
  is plugged in.
- **What it cannot do.** It wakes no PC that sleeps already. Closing a laptop or choosing Sleep still does what it always did.
- **The window is closed.** With a connected phone the app goes on, with its sign near the clock of Windows, which Windows 11
  often keeps behind the small arrow. The model leaves the graphics card at once, unless the person has chosen to keep it
  there, and the next message brings it back. What plays in the browser beside the chat goes silent. "Hey Alfred" goes on
  listening when the person has switched it on. A right click on the sign ends the app, and so does another program that
  closes the hidden window.
- **It ends by itself** when the last phone is signed out, when the phone page is switched off, and when a setup waits for it.
  A job is always finished first.
- **The chats stopped.** Nobody is there to press "Try again", so the app does it: at once, and then with longer and longer
  pauses.
- **The way through Tailscale is gone,** because Tailscale stopped or does not know it any more. The app opens it again after
  two seconds, and as long as that does not help, with longer and longer pauses of up to a minute.
- **Together with Windows,** only when the person switches it on. Windows starts `FinalCommand.exe --with-windows` after the
  sign-in. No window opens and no model is loaded until somebody needs it. Windows keeps this choice, under
  `HKCU\Software\Microsoft\Windows\CurrentVersion\Run`. The app takes it back when no phone is left, and the uninstaller does
  so too.

## The files

| File | What it does |
| --- | --- |
| `guard.cjs` | Looks at every request first: account, address, name of the PC, page |
| `passkey.cjs` | Checks passkeys with the tools that come with Node, without a new library |
| `book.cjs` | The list of phones, sealed by Windows for the person who is signed in |
| `door.cjs` | The server on 127.0.0.1, the sign-in and its end |
| `acts.cjs` | Everything a phone may ask for |
| `asks.cjs` | The questions that the jobs wait with, and the way of an answer back to the engine |
| `may.cjs` | What a step looks like on the phone, and whether a yes from there counts |
| `signs.cjs` | What the words of a command or a script tell about it |
| `link.cjs` | Signs in to the engine as a second program beside the window. Its key never leaves the PC |
| `story.cjs` | Turns the engine's record into small messages: who said what, and which step runs |
| `desk.cjs` | Joins everything with the app: the switch, the way through the network, the settings page |
| `tailscale.cjs` | Asks the Tailscale program how things stand, and opens and closes the way |
| `pair.cjs` | Connects a new phone: the code, the number, the yes at the PC |
| `qr.cjs` | Draws the code for the camera |
| `page/page.js` | Face ID, the lock, the connection to the PC |
| `page/inside.js` | The list of the chats, one chat, the message box and the choices |
| `page/text.js`, `page/formula.js` | Draw the answers: text, tables, code, formulas |
| `page/worker.js` | Keeps the empty page on the phone |

The settings page itself is `app/phone.js` with `app/phone.css`. `app/stay.cjs` lies beside the other parts of the app, because
staying awake during a job is for everybody.

## The tests

`docs/PhoneChecks.cjs` tests the door, and `docs/PhonePairChecks.cjs` the connecting, with a phone made of code and small
stand-ins for the engine and for Tailscale (`docs/phone/stand-in.cjs`). Every way of breaking in is in there, and each of them
has to fail.

`docs/PhoneStayChecks.cjs` tests staying within reach, with a made-up Windows and a clock that the check turns.

`docs/PhoneAskChecks.cjs` tests the yes before a step: a few hundred sample steps with what the phone has to say about them
(`docs/phone/steps.cjs`), and then every way to get a yes without the person. New signs belong into the samples first.

`docs/PhonePageChecks.cjs` opens the real page in a small separate copy of the window program. It has the size of an iPhone,
fingers and Face ID, and behind it is a PC with chats that are made up (`docs/phone/pc.cjs`). A check can cut the connection,
lose an answer or start FinalCommand anew. `FC_ONLY` runs only the checks with these words in their name.

To see the page while working on it: `runtime\harness\node.exe docs\PhonePageChecks.cjs --look`. It opens the same page
and the same made-up PC in a window, with the mouse as the finger. When a file in `app/phone` changes, it starts anew. It is Chromium
in the size of an iPhone, so it does not show what only Safari does: its bars, the keyboard, sheets and the Home Screen.
With `--remote-debugging-port=9333` as well, another program can look at the page and press its buttons.
