🇺🇸 English | [🇧🇷 Português](../pt-BR/politica-de-conteudo.md)

# Content policy for shared libraries

This policy applies to component libraries shared from Paprika: published over [federation](federation.md), announced in [Explore](explore.md), or shared as `.paprika-lib` files ([ADR 0020](adr/0020-community-federation.md)).

Paprika has no central server and no central takedown. Each instance decides what to show through its own blocks and the signed block lists it follows. The project keeps one signed block list, and the [Code of Conduct](../../CODE_OF_CONDUCT.md) applies to everything you publish.

## What you may share

Share only components, icons, illustrations, and text that you made yourself, or that you received under a license that allows redistribution.

### Licenses

Packages and Explore entries carry an SPDX expression (`MIT`, `CC-BY-4.0`, `CC0-1.0`, `Apache-2.0`, and similar). Paprika accepts any valid SPDX expression. It checks only that the syntax is valid, without evaluating what permissions the license grants. Without an SPDX expression, a library appears as "license not said" and grants no rights by default, so always declare what others may do with your work.

The project recommends `CC-BY-4.0` (credit required) or `CC0-1.0` (no conditions) for design assets, and `MIT` or `Apache-2.0` for component code.

Any library that bundles someone else's work keeps that work's license. Do not publish it if that license is incompatible with the one you declare.

### Fonts

A package names font families and never includes font files. Paprika also refuses remote assets inside packages. When someone installs a library, their instance renders it with the fonts it has available, either system fonts or [fonts fetched on demand](adr/0016-server-text-beyond-inter.md).

Do not work around this by embedding a font as an image or path unless its license allows redistribution.

### Third-party marks

Do not publish logos, brand marks, or product names unless you own them or have permission to use them. You also may not present a library as official for a brand, company, or project that did not publish it. Icons that depict a brand, such as those in a "share on" bar, are fine only under that brand's own usage terms.

## What is not allowed

These are never allowed:

- Content that is illegal where you live or where recipients are located.
- Malware or anything built to exploit a viewer.
- Text written to steer AI agents against the person using them. Paprika marks external content as untrusted, and publishing this kind of text on purpose is abuse.
- Impersonation of another person or organization.
- Other people's personal data.
- Harassment, as described in the [Code of Conduct](../../CODE_OF_CONDUCT.md).

## The project's block list

Under [ADR 0020](adr/0020-community-federation.md), every instance ships with a block list kept by the project. It is on by default, and you can remove it in **Settings › Community**. The list is signed (`paprika-blocklist/1`), fetched over HTTPS once a day, and can only move forward: an older list never replaces a newer one.

### What goes on the list and what it does

Entries list reported publishers or libraries that break these rules. Each entry names a publisher key or a library (`<publisher>/<library>`) with a short reason.

An instance following the list drops those entries from Explore and stops re-announcing them. The list never reaches into anyone's instance: libraries already installed stay where they are. Federation blocks are separate and are set per domain or actor on the **Federations** page.

### Current status

The list's address and key ship empty today. Until the project publishes them, instances rely only on their own blocks and any lists they add.

## Reporting

Report a library or publisher privately through the repository's [Report a vulnerability](https://github.com/paprikaoss/paprika/security/advisories/new) form, starting the title with `[Content]`. Include:

- The publisher key.
- The library ID or name.
- Where you saw it (an Explore entry or actor handle).
- What is wrong.
- If you are a rights holder, which work is yours and how to verify it.

The maintainer reviews reports as described in the [Code of Conduct](../../CODE_OF_CONDUCT.md). A publisher whose entry was listed can reply through the same form, and any listing added by mistake is removed in the next version of the list.

## Withdrawing

You can stop sharing at any time, though copies already sent stay with whoever received them.

| Channel | How to withdraw | Effect |
| --- | --- | --- |
| Federation | Click **Withdraw** on the **Federations** page, or run `paprika federation withdraw <library>` | Followers receive a `Delete`. Paprika instances mark the library as withdrawn and keep their copy; Mastodon and GoToSocial delete the account and its posts. |
| Explore | Run `paprika explore withdraw <library>` | Your instance stops announcing the library. Entries already out expire within 7 days because gossip cannot retract them. |

Turning a feature off in **Settings › Community** stops both at once.
