# Waymark Range security policy

## Report privately

On the [Security tab](https://github.com/guangxiangdebizi/waymark-range/security), choose **Report a vulnerability**. Do not disclose details in a public issue or pull request. If the option is unavailable, keep the details private until the channel opens.

Security fixes target the **latest release**. Include the affected version and whether you checked the latest release.

Name the component, OS, runtime version and, if relevant, the browser, direct or proxied entry, invitation type and consent version. Describe the affected data, who could access it, expected and observed behaviour, and minimal steps on your own instance with fictional task data. For deletion reports, say whether the export was registered, in its original location and writable.

**Never send cookies, tokens, private keys, invitation or withdrawal links, or recordings of people.** Do not attach participant codes, real session files, raw logs, exports or reports. Use invented identifiers and a short example with synthetic values.

## What to report

Report a failure of invitation, consent, participant separation, data exclusion or withdrawal rules. Examples include recording a session before agreement, showing one participant another's data, retaining typed text in the event stream, or leaving a withdrawn participant's rows in a registered export that is still present and writable. These examples define scope, not known defects.

## What to expect

- [Collection](arena/CONTRACT.md): after invitation and consent, the arena measures browser features, connection details, movement and key categories and timing. The server sees the IP address in memory and records a network prefix. Treat exports as sensitive. Using a person's input rhythms to train an imitation model requires separate permission.
- [Withdrawal](arena/README.md): revoking an invitation prevents new use but does not erase past sessions. Withdrawal removes the participant's sessions and matching records in registered exports still in place and writable. A shared invitation remains usable by others. Operators must separately remove copies, backups and derived results. Server-side deletion alone cannot clear marks in an absent browser.
- [Measurements](analyzer/README.md): a difference from scripted Chrome is an observation, not by itself a security defect. Missing measurements do not establish a match. The [third-party notice](NOTICE.md) distinguishes methods used here from separate tools and datasets.
