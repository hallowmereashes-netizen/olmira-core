# Secure Stock Media Connectors

OLMIRA-native stock-media search and secure Asset Library handoff for Pexels,
Pixabay and Coverr. Server adapters are isolated behind the `./server` export;
the default export contains only contracts and deterministic term derivation.

The ordered-search behavior was independently implemented after reviewing
MoneyPrinterTurbo at commit `110997c15abd1660b00add8e41feefedb3df6a8c`.
No MoneyPrinterTurbo source code or bundled media was copied.

Remote references are untrusted until the Provider Security secure-download
broker validates their network destination, redirects, size, MIME and content.
