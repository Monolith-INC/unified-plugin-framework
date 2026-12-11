# UPF-14: Use the local desktop for Azure OAuth

UPF 0.14.1 verified a live Azure read after the owner reopened Microsoft sign-in in the correct local browser.

| Requirement | Change and acceptance |
| --- | --- |
| UPF-14-1: Default browser | Pass the XDG config and data locations to the pinned Microsoft connector. Test all four paths and verify that a browser override or PAT is not forwarded. |
| UPF-14-2: Local recovery | For Azure connector or read sign-in failures, direct users to retry the same read on the local desktop or with approved host execution. Test that other trackers retain their recovery guidance. |
| UPF-14-3: Approval boundary | Keep the existing native Azure write gates and no-replay behavior. Do not write to a live test item. |

Verify the focused connector and recovery tests, full repository checks, and immutable published package. A packaged test does not establish live OAuth inside a host sandbox.
