# Codex recovery specification

## AC-FR-001-1

Given the hook has read revision A and a second writer saves revision B, when the hook tries to save using A, then the hook reports the skipped checkpoint and the newer bytes and active progress remain intact. [FR-001](decision.md#fr-001)

## AC-FR-002-1

Given only unreadable records exist, when Codex starts the chat, then the startup hook exposes the missing-history warning and preserves those files. [FR-002](decision.md#fr-002)

## AC-FR-002-2

Given unreadable records and a readable prior snapshot exist, when Codex starts the chat, then the hook includes the recovered context and the recovery warning. An ordinary fresh chat should not receive a warning. [FR-002](decision.md#fr-002)

## AC-FR-003-1

Given a valid revision, when the hook receives the same completed turn twice, then one event is recorded and its progress is preserved. Given an old runtime with no revision, the hook returns a diagnostic and issues no checkpoint. [FR-003](decision.md#fr-003)
