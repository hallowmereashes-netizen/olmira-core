# Media Pipeline Utilities

OLMIRA-native media probe, timed transcript, subtitle, safe clip extraction,
and deterministic aspect/crop primitives. Browser-safe contracts are exported
from the package root; process, filesystem and worker code exists only under
`./server`.

MoneyPrinterTurbo commit `110997c15abd1660b00add8e41feefedb3df6a8c` was
reviewed as an architectural reference. No upstream code or media was copied.
Remotion and AudioEngine remain OLMIRA's authoritative render path.
