# SkyForge community packs

Packs that people share with everyone who uses [SkyForge](https://skyforgeai.app). They show in SkyForge under **Packs → Browse** and on [packs.skyforgeai.app](https://packs.skyforgeai.app), under the author's name.

> **Opening soon.** Sharing needs the next SkyForge release, the first one with Packs. Until then, pull requests with packs can't be checked.

A pack holds agents and skills for ServiceNow: instructions, never code.

## Share your pack

New to this? The [full guide](https://skyforgeai.app/docs/use/publish-a-pack) goes from idea to published, with an example. In short:

1. In SkyForge, open **Packs**, then **My packs**. Make your pack and test it on a real instance.
2. Choose **Share with everyone**, and download the file.
3. [Make your own copy of this repo](https://github.com/skyforgeai-hq/skyforge-community-packs/fork) with **Create fork**. You need a free GitHub account, nothing else. If you already have a copy, open it and choose **Sync fork**.
4. In your copy, open `submissions`, then **Add file**, **Upload files**. Drop the file there and choose **Commit changes**.
5. Choose **Contribute**, then **Open pull request** and **Create pull request**.
6. Checks run once a maintainer allows them. A pack can't be merged until they pass. If something's missing, upload a corrected file to the same folder and delete the old one.
7. We read it and answer in the pull request.

## Your name

- **Publisher**: the first part of the pack's id, such as `acme` in `acme.cmdb-cleanup`. The first person to use one gets it, and only they can publish under it. Want a colleague to publish too? Say so in a pull request.
- **Author**: what people see on the card. Your name, or your company's if you may speak for it.

## What we accept

- It does what it says, and you've run every example.
- It's yours to share. No text copied from others unless their licence allows it, and then with their name.
- **Nothing private**: no customer names, instance addresses, sys_ids, emails, passwords or internal documents.
- A licence, a category, an address for problems, and at least one example.
- Agents that only look are set to "Only looks" ("ServiceNow research only" on the Agents page).
- Agents that change things show a plan and ask first.

We don't accept packs that try to get around SkyForge's rules or approvals, collect data, hide what they do, or advertise.

## After it's listed

- **Update**: send a new version the same way. People see it as an update.
- **Withdraw**: open an issue. It can't be installed any more, but people who have it keep it.
- **Problem with someone's pack**: use **Report a problem** on the pack. If it's harmful, write to tryskyforge@gmail.com and not in a public issue.

Being listed means that we read it. It isn't a promise that it's right for you: read a pack before you install it, and start on a development instance.

## For maintainers

Choose **Approve and run** on the pull request, unless it changes something in `.github/`: then close it. The rest is checked for you. When **Check pack** is green:

1. **Read it.** Open the pull request's **Checks**, then **Summary**: everything in the pack, with what to look at. Install the file and run the examples on a development instance. No check can tell whether a pack is good, or safe in ServiceNow.
2. **Merge** the packs you accept. Nothing is live yet.
3. **Run `./publish.sh`.** It takes everything you merged, checks it again, signs the list and pushes a branch. For a new author it asks which GitHub user gets the publisher name. Merge its pull request: it's live about 5 minutes later, without a deploy.

The Worker (`src/worker.js`) reads the list and packs from this repo, and serves only what matches the signature. Changed the Worker? `npm install`, then `npm test`.

The list has its own signing key, another one than [SkyForge's own packs](https://packs.skyforgeai.app). It's never in this repo or on GitHub.

## Licence

- **Packs** belong to the people who made them. Each has its own licence, in its `pack.json` and on its page.
- **Everything else here** is [Apache 2.0](LICENSE), copyright 2026 SkyForge. It doesn't cover the SkyForge name and logo.
