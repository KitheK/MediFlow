# Mock-ups

The look Kithe approved on 25 December 2026. Open a file in a browser to see it. Every name, code and figure is made up.

| Mock-up | Shows | Issues that build it |
| --- | --- | --- |
| [Staff dashboard](staff-dashboard.html) | The staff menu, who is waiting, beds in use and today's visits | E8-7, E8-9 |
| [Patient record](patient-record.html) | One patient as staff see them: decisions, stays, sign-in code and contact | E8-10, E8-16, E8-18 |
| [Patient home](patient-home.html) | The patient menu, a question that is waiting and the next visit | E9-1, E10-5 |
| [Care decision](care-decision.html) | A proposed treatment and the ways to answer it | E9-5 |
| [First sign-in](first-sign-in.html) | Setting up a sign-in with the code from a card | E9-3 |
| [Icons and colours](icons-and-colours.html) | Every icon with its one meaning, the colours and the lettering | E8-2, E8-3 |

## How to use them

- Follow the layout, the words' tone, the spacing and the icons. Take colours, text sizes and lettering from
  `packages/tokens`, never from these files.
- Don't copy their code. It is a drawing: the styles are inline, the buttons do nothing and many links lead nowhere.
- Marigold means only that someone is waiting.
- A page without a mock-up uses the same menu, headings, cards, tables and buttons as the nearest one here.
- No mock-up shows an error, an empty list or a page that is still loading. Build them from the same parts.

## Where they don't decide

The issue, the contracts and the lane's `AGENTS.md` win over a mock-up. One difference is known: in the care decision,
Accept stands out in teal. The patient lane says that no answer may look like the expected one, so all the answers get
the same look.

The lettering shows after `make web-install`, because the font is in an installed package. Without it, the pages use
Verdana.
