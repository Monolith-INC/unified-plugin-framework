// Exact unmodified runtime files from the three verified Review Toolkit 0.6.1 owner release archives.
export const REVIEW_VERSION = "0.6.1";
export const REVIEW_PLUGIN_SHA256 = "d58e5b5352ab1fe800f6ec031f8cc0282f357067dea42da3908b7c1b19bc430f";
export const REVIEW_RUNTIME_FILES: Readonly<Record<string,string>> = Object.freeze({
  "adapters/claude/README.md": "52e4f34cd242a453429ba280ad38d96e148d909468dff56966dd81e73e698f8b",
  "adapters/claude/agents/mcrt-review-adversarial.md": "2ef216f29b869f2de8fc5a1e9d906327307852123382c124c713b79c999ce796",
  "adapters/claude/agents/mcrt-review-discovery.md": "708450c32073ee68eb4750caf4400e89dee7ed79fe51adbc7e175dc544aab620",
  "adapters/claude/agents/mcrt-review-poster.md": "1ac284bfb36192f930bb2678f7bc10f63d225f61e905d225ce78ae2f65a75229",
  "adapters/claude/agents/mcrt-review-validator.md": "c1f11beb5b2d1af21f709f7e04cf4596f9a4a09538764793a9de7e9aba1ceb99",
  "adapters/claude/install_claude_adapter.py": "8185e673068152d7fa5fa56df797f2fcc4631cdf02d54fb0dfeb7dd073d31672",
  "adapters/claude/mcrt_poster_guard_hook.py": "31c85ef53acd12c39e961016e4aeb8d26fa52df5095d91664d84446b1e45b8e7",
  "adapters/claude/mcrt_review_guards.py": "352620f68c857fc7b44b6928b62af3ce7fff595eea28bb3b0c85ae55a3e591a9",
  "adapters/claude/skills/mcrt-review/SKILL.md": "5a737fba7fb7183453dd77513b939d3b160666bf28118357037fe196953b9697",
  "adapters/codex/README.md": "b83fe6e3c4bb24af56e13e7bf5dc33c2653e98829fc547483ee8367409f4d1f2",
  "adapters/codex/agents/mcrt_review_adversarial.toml": "2ad294474fd098548b4f90c95b316c5bd247fe56d3c3eb83970a39354f38b300",
  "adapters/codex/agents/mcrt_review_discovery.toml": "5d65df9b0667d015a24f5a0ce188fe938e0934b3570d505782447fb73904be34",
  "adapters/codex/agents/mcrt_review_orchestrator.toml": "eda8b81d0e529e8d2ee494c84255e6307cc80d5811a74a9c3700b113c7184630",
  "adapters/codex/agents/mcrt_review_poster.toml": "db5256de9790e073c87632837f0e1f23eedff6309f210b019e62c530adb6beaf",
  "adapters/codex/agents/mcrt_review_validator.toml": "3d74b3705d0d4cd04513ae2775281ee88a7ee95476965ce9f70696ab0641f276",
  "adapters/codex/install_codex_adapter.py": "3d2c480ba04f667143ee539ce1f4255eeb0ed2ce877576c3b3057ee00bc86e34",
  "adapters/codex/mcrt_review_guards.py": "a3b5631934413d65a4beea357df893e0e254c2b1a39bbda1a19ec20aa7c71d7a",
  "adapters/codex/mcrt_review_hook.py": "298385994eb8df258e8400d6ccdbc82008b93cf59d58f98f2a5b84b80f832c17",
  "adapters/codex/skills/mcrt-review/SKILL.md": "9fbf766afc273ce7fd0f86f84d9ad83f4e286fcc191b79b7aae76e18c180fa75",
  "adapters/knowledge/README.md": "d95f0406dee56bb3fa62f29578f9878a4e30e8efe4cfc1ca441fd29b783ed63a",
  "adapters/knowledge/install_knowledge_adapter.py": "6f300c4516e37c7f682767854f310eab061c310855e5d223ef3c263d9ac74e34",
  "adapters/knowledge/knowledge_store.py": "bd11a2f72c53303fab83c1b848d3a697eb646c1ad361e7f1c61e1e67a7b4352c",
  "adapters/knowledge/mcrt_knowledge_mcp.py": "f4466038beb1e3e8bbba35a705c036692a9ecbe399d2231ed3e96a214ba78b11",
  "adapters/knowledge/pyproject.toml": "d336c7b96355d54098e042b3dfcc8dd86a837b8661e31bbd70559a6313808ad6",
  "core/__init__.py": "a0ecc530ed7106cebbe74e8a05c662b397eca943ac258245fd06ae1d2b9214fc",
  "core/install_config.py": "57647b5a66069e2a68e099c6778ac2f63ba1a845551d31302af652d43e87a529",
  "core/install_hooks.py": "6e4274ff16492fa4eb824999543242e4921587737ad78def8ed0efa5266c9280",
  "core/install_review.py": "e7716243e3f7ad27b614c7219ea32537d68c0fefdccc5db139d49cbfa377c370",
  "core/install_toml.py": "63b272429e91d448403bbb1dfa3c46214df8c067547dd4bd39473f31192fba6f",
  "core/review_harness/__init__.py": "dd870f563a29643a358fedce711c42cead8317ff5dbfcdce24c7e00363846019",
  "core/review_harness/checkpoints.py": "91a171a6cb0603bf8fc9c4983f4ad34e0d6027f92dd5de18b176400f631b3bb7",
  "core/review_harness/contracts.py": "8d6d5c28e50c549d576cb36aa2762ea9ba52b139b79b1f1572fc5d848e5a1063",
  "core/review_harness/gate.py": "c3ba4a401cf3f54b86dd3c203cccaafa938d629cfd8046decc293032d3e13f9e",
  "core/review_harness/schema/sources-v2.schema.json": "c40396238efa306a646dd31ba1f6f077390b0a555a69a204f4ea92366a66c4fa",
  "core/review_harness/schemas.py": "2af1ad2302c08f4656bf7ca8c9a7b3b8f48cd74960a74eabaddf1c5fa93b4bb1"
});

// Independently verified legacy 0.6.0 release templates and hook/server entry points.
export const LEGACY_REVIEW_OWNER_FILES: Readonly<Record<string,string>> = Object.freeze({
  "adapters/claude/agents/mcrt-review-adversarial.md": "2ef216f29b869f2de8fc5a1e9d906327307852123382c124c713b79c999ce796",
  "adapters/claude/agents/mcrt-review-discovery.md": "708450c32073ee68eb4750caf4400e89dee7ed79fe51adbc7e175dc544aab620",
  "adapters/claude/agents/mcrt-review-poster.md": "1ac284bfb36192f930bb2678f7bc10f63d225f61e905d225ce78ae2f65a75229",
  "adapters/claude/agents/mcrt-review-validator.md": "c1f11beb5b2d1af21f709f7e04cf4596f9a4a09538764793a9de7e9aba1ceb99",
  "adapters/claude/mcrt_poster_guard_hook.py": "31c85ef53acd12c39e961016e4aeb8d26fa52df5095d91664d84446b1e45b8e7",
  "adapters/claude/skills/mcrt-review/SKILL.md": "5a737fba7fb7183453dd77513b939d3b160666bf28118357037fe196953b9697",
  "adapters/codex/agents/mcrt_review_adversarial.toml": "2ad294474fd098548b4f90c95b316c5bd247fe56d3c3eb83970a39354f38b300",
  "adapters/codex/agents/mcrt_review_discovery.toml": "5d65df9b0667d015a24f5a0ce188fe938e0934b3570d505782447fb73904be34",
  "adapters/codex/agents/mcrt_review_orchestrator.toml": "eda8b81d0e529e8d2ee494c84255e6307cc80d5811a74a9c3700b113c7184630",
  "adapters/codex/agents/mcrt_review_poster.toml": "db5256de9790e073c87632837f0e1f23eedff6309f210b019e62c530adb6beaf",
  "adapters/codex/agents/mcrt_review_validator.toml": "3d74b3705d0d4cd04513ae2775281ee88a7ee95476965ce9f70696ab0641f276",
  "adapters/codex/mcrt_review_hook.py": "298385994eb8df258e8400d6ccdbc82008b93cf59d58f98f2a5b84b80f832c17",
  "adapters/codex/skills/mcrt-review/SKILL.md": "9fbf766afc273ce7fd0f86f84d9ad83f4e286fcc191b79b7aae76e18c180fa75",
  "adapters/knowledge/mcrt_knowledge_mcp.py": "f4466038beb1e3e8bbba35a705c036692a9ecbe399d2231ed3e96a214ba78b11"
});
