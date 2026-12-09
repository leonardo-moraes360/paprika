🇺🇸 English | [🇧🇷 Português](../pt-BR/politica-de-conteudo.md)

# Content policy for shared libraries

This policy covers the component libraries people share from Paprika: published outside over [federation](federation.md), announced in [Explore](explore.md), or passed around as `.paprika-lib` files ([ADR 0020](adr/0020-community-federation.md)). It says what may be shared, how the project moderates, and how to withdraw.

Paprika has **no central server and no central takedown**. Each instance decides what it shows: by its own blocks and by the signed block lists it follows. The project keeps one such list (below), and the [Code of Conduct](../../CODE_OF_CONDUCT.md) applies to what you publish.

## What you may share

- **Only what you have the right to share.** Components, icons, illustrations and text you made, or that you received under a license that lets you redistribute them.
- **A license, in SPDX.** Packages and Explore entries carry an SPDX expression (`MIT`, `CC-BY-4.0`, `CC0-1.0`, `Apache-2.0`, …). Paprika accepts any valid SPDX expression and checks only its form, not what it allows. Without one, the library is shown as "license not said" and the default is that nothing is granted: say what people may do.
  - For design assets the project recommends `CC-BY-4.0` (credit required) or `CC0-1.0` (no conditions). For component code, `MIT` or `Apache-2.0`.
  - A library that bundles someone else's work keeps that work's license. If it is not compatible with the one you declare, do not publish it.
- **Fonts.** A package names font families; it never carries font files, and Paprika refuses remote assets inside packages. Whoever installs a library renders it with the fonts their instance has (system fonts or [fonts fetched on demand](adr/0016-server-text-beyond-inter.md)). Do not try to work around this by embedding a font as an image or path unless its license allows redistribution.
- **Third-party marks.** Do not publish logos, brand marks or product names you do not own or have permission to use, and do not present a library as official for a brand, company or project that did not publish it. Icons that depict a brand (for example in a "share on" bar) are fine only under that brand's own usage terms.
- **Not allowed at all:** content that is illegal where you or the people who receive it are, malware or anything built to exploit a viewer, text written to steer AI agents against the person using them (Paprika marks everything from outside as untrusted, but publishing it on purpose is abuse), impersonation, personal data of other people, and harassment as described in the Code of Conduct.

## The project's block list

ADR 0020 gives each instance a block list kept by the project, on by default and removable in **Settings › Community**. It is signed (`paprika-blocklist/1`), fetched over https once a day, and can only move forward: an older list never replaces a newer one.

- **What goes on it:** publishers or libraries that break the rules above and that someone reported. Entries name a publisher key or a library (`<publisher>/<library>`), with a short reason.
- **What it does:** an instance that follows the list drops those entries from Explore and stops re-announcing them. It does not reach into anyone's instance: libraries already installed stay where they are, and federation blocks are separate (per domain or actor, on the Federations page).
- **Status:** the list's address and key ship empty today. Until the project publishes them, instances only have their own blocks and any lists they add.

## Reporting

Report a library or publisher privately through the repository's [Report a vulnerability](https://github.com/leonardo-moraes360/paprika/security/advisories/new) form, with a title that starts with `[Content]`. Include the publisher key, the library id or name, where you saw it (Explore entry or actor handle) and what is wrong. A rights holder should say which work is theirs and how to check it.

The maintainer reviews reports as the Code of Conduct describes. A publisher whose entry was listed can answer through the same form; a listing that was a mistake is removed in the next version of the list.

## Withdrawing

You can stop sharing at any time, but **copies already sent stay with whoever received them**.

- **Federation:** **Withdraw** on the Federations page, or `paprika federation withdraw <library>`. Followers get a `Delete`: Paprika instances mark the library as withdrawn and keep their copy; Mastodon and GoToSocial drop the account and its posts.
- **Explore:** `paprika explore withdraw <library>`. The instance stops announcing it; entries already out expire within 7 days, because gossip cannot take them back.
- **Turning a feature off** in **Settings › Community** stops both at once.
