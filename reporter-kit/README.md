# Reporter kit

Run your own reporter server for [MonaRank](https://monarank.xyz), the
on-chain reliability score for Stellar anchors.

An anchor is a service that moves money between Stellar and banks. A reporter
is a server that checks every anchor around the clock and publishes a score
for each. Scores from several independent servers are combined on-chain, so no
single server decides an anchor's score. Yours would be one of them.

You do not need to be a developer. You need a small server, one hour, and the
steps below.

## What your server does

- Every 20 minutes it checks whether each anchor's public services answer. It
  only reads: it never completes a transfer and never moves money.
- It keeps the evidence behind every check and shows it on a public web
  address, so anyone can verify your scores.
- Until you are approved it writes nothing on-chain. This is called shadow
  mode.
- Once approved, it publishes its scores to the MonaRank contracts on the
  Stellar **testnet**, where the currency has no value.

It asks for no personal information. What others can see: your server's
address (IP), its reporter address (starts with `G`), its scores and its
evidence. Your name appears nowhere.

## Before you start

- **A new server used for nothing else.** Ubuntu 24.04 or 26.04, 2 CPUs, 4 GB
  of memory, 40 GB of disk, with a public IP address. Any provider will do.
- **The `root` password or key** your provider gave you. It is yours alone:
  nobody from MonaRank needs it or will ask for it.
- **Port 80 open.** Most servers have it open already. If your provider's
  panel has a "firewall" page, allow incoming TCP port 80.

## 1. Install

Connect to your server. On Windows open *PowerShell*, on a Mac open
*Terminal*, and type this with your server's IP address:

```bash
ssh root@YOUR-SERVER-IP
```

If this is your first time on the server, change the password your provider
sent you:

```bash
passwd
```

Then paste this one line and press Enter:

```bash
curl -fsSL https://raw.githubusercontent.com/rbeyzas/Anchor-Status/main/reporter-kit/install.sh | bash
```

It takes a few minutes. At the end it says **Done** and shows your reporter
address:

```
Reporter address: GDWWFH2F…
```

Send that address and your server's IP address to MonaRank.

> The installer also creates your server's secret key. It stays in a file on
> your server and is never shown. Nobody should ever ask you for it. If you
> see something that starts with `S` and is 56 characters long, do not share
> it, not even in a screenshot.

If it stops with a message instead, run the same line again. If it stops
again, send us the last lines it printed.

## 2. Check that it is measuring

Wait two hours, then type:

```bash
anchor-reporter status
```

```
Reporter address: GDWWFH2F…
Balance:          10000.0000000 testnet XLM
Application:      applications not open yet
Publishing:       no (measuring only)
Last round:       6 minutes ago
Cards measured:   104, the latest 12 minutes ago
Evidence:         http://YOUR-SERVER-IP/evidence/ (116 documents)
Disk free:        35G
Code:             c0d92814…
```

Your numbers will differ. `Cards measured` counts every score so far, about a
hundred more each hour.

`Last round` should be less than an hour ago. That is all there is to do for
now: you can close the window, the server keeps working by itself.

Opening the evidence address in a browser shows "403 Forbidden". That is
right: each document has its own address, and there is no list.

## 3. Apply

When MonaRank tells you applications are open:

```bash
anchor-reporter update
anchor-reporter apply
```

The first line gets the latest code. The second sends your application
on-chain and prints a link to it. Send us the link.

## 4. Start publishing

MonaRank's administrators approve the application; two of them have to sign.
When they tell you it is done:

```bash
anchor-reporter publish
```

It checks the approval on-chain first and changes nothing if it is not there.
From the next round your server's scores go on-chain. During the first days
only some anchors get a score from you: your server holds a score back until
it has measured that anchor long enough to be sure of it.

## While it runs

Look once a day with `anchor-reporter status`. All the commands:

| Command | What it does |
| --- | --- |
| `anchor-reporter status` | is it measuring, approved, publishing |
| `anchor-reporter log` | the last lines of its log, to send us when something looks wrong |
| `anchor-reporter round` | measure now instead of waiting |
| `anchor-reporter apply` | send the application (step 3) |
| `anchor-reporter publish` | start publishing (step 4) |
| `anchor-reporter pause` | stop publishing; measuring goes on |
| `anchor-reporter update` | get the latest code |

Your server never updates its MonaRank code by itself. You decide when, with
`anchor-reporter update`.

**If the server was off:** turn it on again. It continues by itself.

**If `Last round` is hours old:** restart the server with `reboot`, wait an
hour, and look again. If nothing changed, send us the output of
`anchor-reporter log`.

**If you want to stop:** run `anchor-reporter pause` and tell us, then you can
delete the server. Your published scores stay on-chain.

## For the curious

- [`install.sh`](install.sh) is everything the installer does. It runs the
  measuring as an ordinary user without administrator rights, not as `root`.
- [`env.template`](env.template) holds the settings. The scoring method and
  its version are the same on every reporter
  ([how scores are computed](../docs/SCORING.md)).
- To run an exact version of the code, put its commit in front of `bash`:
  `… | REPORTER_REF=<full commit> bash`.
- Anchors see your checks under the name `MonaRank-probe`, with our contact
  address, so their questions come to us.
