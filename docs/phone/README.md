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

## What a phone may do

The list is in `app/phone/acts.cjs`. What is not in it does not exist for a phone.

| From the phone | Only at the PC |
| --- | --- |
| Read chats and write messages | Full access |
| Start and stop jobs in Ask or Auto | Terminal and safety settings |
| Choose the model and how long it thinks | Installing programs, connecting services |
| Sign this phone out | Payments, sign-ins, publishing, deleting, pairing a phone |

## The files

| File | What it does |
| --- | --- |
| `guard.cjs` | Looks at every request first: account, address, name of the PC, page |
| `passkey.cjs` | Checks passkeys with the tools that come with Node, without a new library |
| `book.cjs` | The list of phones, sealed by Windows for the person who is signed in |
| `door.cjs` | The server on 127.0.0.1, the sign-in and its end |
| `acts.cjs` | Everything a phone may ask for |
| `link.cjs` | Signs in to the engine as a second program beside the window. Its key never leaves the PC |
| `story.cjs` | Turns the engine's record into small messages: who said what, and which step runs |

`docs/PhoneChecks.cjs` tests all of it, with a phone made of code and a small stand-in for the engine. Every way of breaking
in is in there, and each of them has to fail.
