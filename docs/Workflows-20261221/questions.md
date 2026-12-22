# Live project prompts

Tickets are randomized per project. The app received only the user messages below, one at a time. The runner changes the export between requests where indicated in the audit and switches model in the same conversation. No reference answers were passed to the models.

## logs18V

1. hey people keep saying this app eats tokens. can u go thru our runs n see if the new build actually brought usage down? im gonna need the before n after for each model and whats driving the difference. leave a short markdown note here for the release meeting n dont commit. the ticket is [ticket]

2. quick side thing whats https://github.com/ggml-org/llama.cpp for n am i already signed in to github on here? just check dont change anything

3. back to the release meeting. which single turn was the most expensive across those runs and how much of it was actually generated? double check n update that same note with the breakdown of that turn n our ticket. no commit

4. ok so do u think we should ship it based on all that or is there a catch? i need the short version with the numbers n our ticket

## jobs19V

1. hey im taking over this little project. can u figure out what it does and how current our data is compared to https://github.com/datasets/co2-ppm ? leave everything alone for now. btw the ref for our handoff is [ticket]

2. ok i need a yearly report i can rerun when we get new numbers. can u build that here n try it out? give me the last two complete years, what each averaged and the change in ppm to 2 decimals. leave me a short markdown report i can send around. keep what we already use working and dont commit anything

3. before i hand it over can u make sure weve got tests covering the year cutoff as well and lmk if everything passes?

4. they just sent a newer export i put it in the same spot. can u refresh the report n tell me what changed from before? dont touch the input

5. im about to sign off. give me our ref again n a really short handoff for the next person with the current numbers, how to rerun it and whats still uncommitted. check whats actually on disk first

## review20V

1. hey can u take a look at this part of our app n the measurements here? i thought the smaller model would leave more room for context. did it actually and by how much in each session? can u explain why those numbers move around based on the code. dont change anything. this is for [ticket]

2. ok if im using either of those on my laptop on battery what window do i start with on auto? if i plug it back in halfway thru a long reply can it resize right there? give me the file names that back that up n our ticket again. no edits

## live21V

1. hey i just inherited this n need to know if it still works. can u run the monitor and the existing tests here and lmk what actually came back from both? dont change anything. our ticket is [ticket]

2. we got a new export since then i dropped in. can u check the monitor again and give me a quick before n after for the handoff with our ticket? same deal no edits
