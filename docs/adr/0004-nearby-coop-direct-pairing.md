# Nearby Co-op starts with direct QR pairing

On 2026-12-25, for [#30](https://github.com/jerolan/open-bonk/issues/30), we chose two-way QR pairing with a copy/paste fallback and a direct WebRTC DataChannel on compatible Wi-Fi or hotspot networks. The physical two-iPhone prototype connected and both cats could move independently, with median RTT of 8–9 ms. The Host owns one simulation; the Guest sends inputs and renders its own view. This preserves static GitHub Pages delivery and avoids a required signaling server or gameplay relay for the initial increment.

A short Lobby Code would simplify pairing, but requires a rendezvous service. The QR exchange is an intentional initial trade-off; follow-up [#42](https://github.com/jerolan/open-bonk/issues/42) will revisit signaling separately. This decision supersedes the network-multiplayer deferral in ADR-0003 for the scope of #30, not the rest of its browser-only release constraints.
