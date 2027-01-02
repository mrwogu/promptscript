# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [2.1.2](https://github.com/mrwogu/promptscript/compare/v2.1.1...v2.1.2) (2027-01-02)


### Bug Fixes

* **cli:** keep code blocks in the output as they are written ([#1561](https://github.com/mrwogu/promptscript/issues/1561)) ([2f486cc](https://github.com/mrwogu/promptscript/commit/2f486cc40c937ee7b1261dd1655078604d37cc53))
* **cli:** know a hook in a program folder with @ or + ([#1560](https://github.com/mrwogu/promptscript/issues/1560)) ([1dc37a2](https://github.com/mrwogu/promptscript/commit/1dc37a25e3cb4a73defe9052f5079f4e3d5d5334))

## [2.1.1](https://github.com/mrwogu/promptscript/compare/v2.1.0...v2.1.1) (2027-01-02)


### Bug Fixes

* **cli:** count a command runner only where it runs as a program ([#1551](https://github.com/mrwogu/promptscript/issues/1551)) ([d127297](https://github.com/mrwogu/promptscript/commit/d127297f4dc77c33cf84b5bf18b13bc486048a77))
* **cli:** keep user hook commands and match actions by event ([#1539](https://github.com/mrwogu/promptscript/issues/1539)) ([fdef96d](https://github.com/mrwogu/promptscript/commit/fdef96dd4e47b2f3abb108e4549a18fec5ac8ad6)), refs [#1414](https://github.com/mrwogu/promptscript/issues/1414)
* **cli:** keep your own files in a recovered skill folder ([#1550](https://github.com/mrwogu/promptscript/issues/1550)) ([77d1366](https://github.com/mrwogu/promptscript/commit/77d13667fcca2d17bd7a18e278b496b17b053f80))
* **core:** write lists of a skill phase like the formatters do ([#1553](https://github.com/mrwogu/promptscript/issues/1553)) ([e48d3ad](https://github.com/mrwogu/promptscript/commit/e48d3ade015a6da40d2749c6ef354c25b9045cd7))
* **docs:** show both files when an example uses params ([#1549](https://github.com/mrwogu/promptscript/issues/1549)) ([61dc97f](https://github.com/mrwogu/promptscript/commit/61dc97f07c316b016d2fee3bdebad224e424031d))
* **formatters:** keep a project name which is a part of a word ([#1552](https://github.com/mrwogu/promptscript/issues/1552)) ([862b549](https://github.com/mrwogu/promptscript/commit/862b5498c74fe243ab95d2e48bee03793b3d9c79))
* **playground:** colour the code inside of a prompt ([#1548](https://github.com/mrwogu/promptscript/issues/1548)) ([c10cde7](https://github.com/mrwogu/promptscript/commit/c10cde728aba3954d723451d71e43241e247b64c))
* **vscode:** end a code fence only at a fence as long as its start ([#1556](https://github.com/mrwogu/promptscript/issues/1556)) ([c258efb](https://github.com/mrwogu/promptscript/commit/c258efbec9f3122fbece0d5d8033837af862a779))

## [2.1.0](https://github.com/mrwogu/promptscript/compare/v2.0.2...v2.1.0) (2027-01-01)


### Features

* **cli:** migrate Ruler and rulesync projects ([#1516](https://github.com/mrwogu/promptscript/issues/1516)) ([ecc3aca](https://github.com/mrwogu/promptscript/commit/ecc3acaec9188a67e56ef488de7d12ff4f6ebca9))
* **core:** add a shared editor catalogue and completion context ([#1490](https://github.com/mrwogu/promptscript/issues/1490)) ([c69b12d](https://github.com/mrwogu/promptscript/commit/c69b12dca9d0d57b73f75f9ce857f8fdc5dbce36))
* **core:** limit an entry to some targets with onlyFor ([#1480](https://github.com/mrwogu/promptscript/issues/1480)) ([2f84427](https://github.com/mrwogu/promptscript/commit/2f844278768869daf3d108c5101e5bfe32e9c215))
* **parser:** parse broken files and give source ranges to editors ([#1498](https://github.com/mrwogu/promptscript/issues/1498)) ([25eeb59](https://github.com/mrwogu/promptscript/commit/25eeb595bbafc40d3a3c7b9586373d257979cee7))
* **playground:** suggest like the VS Code extension ([#1518](https://github.com/mrwogu/promptscript/issues/1518)) ([9f45da5](https://github.com/mrwogu/promptscript/commit/9f45da5b08756ee6c59f638c88992d475b0d9371))
* **resolver:** read registry copies without Git for an editor ([#1530](https://github.com/mrwogu/promptscript/issues/1530)) ([7616887](https://github.com/mrwogu/promptscript/commit/761688763be3f21fbd9c1d6f75dafb2272805c88))
* **resolver:** read the unsaved text of an editor ([#1519](https://github.com/mrwogu/promptscript/issues/1519)) ([e04732e](https://github.com/mrwogu/promptscript/commit/e04732e3c8273f554012106047cdd8d65cc64d3c))
* **resolver:** tell the place of a missing import ([#1527](https://github.com/mrwogu/promptscript/issues/1527)) ([1fcd643](https://github.com/mrwogu/promptscript/commit/1fcd643946ccdc47b941e66b748e9b46cbda3e05))
* **resolver:** tell which file an import leads to ([#1523](https://github.com/mrwogu/promptscript/issues/1523)) ([9476fd1](https://github.com/mrwogu/promptscript/commit/9476fd119b56d60e50a661b1d084a3e9cf3ca2c0))
* **validator:** scan the reference files and scripts of a skill ([#1511](https://github.com/mrwogu/promptscript/issues/1511)) ([09b6f60](https://github.com/mrwogu/promptscript/commit/09b6f603dc5c9b1e31b41798ca73d791e4dbf148))
* **vscode:** check the project of the open file ([#1532](https://github.com/mrwogu/promptscript/issues/1532)) ([4b1babe](https://github.com/mrwogu/promptscript/commit/4b1babe3a2f29828f09f51e9df0299b86e5fda70))
* **vscode:** check, format and outline .prs files while you type ([#1501](https://github.com/mrwogu/promptscript/issues/1501)) ([64d9863](https://github.com/mrwogu/promptscript/commit/64d9863a338cbabae0733926eed5dc069336b7f7))
* **vscode:** completion for .prs files ([#1515](https://github.com/mrwogu/promptscript/issues/1515)) ([4c65da5](https://github.com/mrwogu/promptscript/commit/4c65da52a7e0e10505f59d06ecc04b64ea405af4))
* **vscode:** go to definition, references and hover ([#1517](https://github.com/mrwogu/promptscript/issues/1517)) ([924facd](https://github.com/mrwogu/promptscript/commit/924facdafd856b48280bfbd876453b46a01d27af))
* **vscode:** show in the hover which file sets a value ([#1534](https://github.com/mrwogu/promptscript/issues/1534)) ([3c2f3b8](https://github.com/mrwogu/promptscript/commit/3c2f3b84fab6152f66abc86632a6ef3e68192b87))


### Bug Fixes

* **cli:** accept only texts in the trusted hosts ([#1520](https://github.com/mrwogu/promptscript/issues/1520)) ([198b776](https://github.com/mrwogu/promptscript/commit/198b7767323b63ad0799e74a3130a52d26e293c2))
* **cli:** ask before removing the copy of a deleted skill ([#1455](https://github.com/mrwogu/promptscript/issues/1455)) ([caa44d1](https://github.com/mrwogu/promptscript/commit/caa44d145c1c964808d641ac7ec8039c72af94ad)), refs [#1404](https://github.com/mrwogu/promptscript/issues/1404)
* **cli:** compare file numbers without rounding ([#1503](https://github.com/mrwogu/promptscript/issues/1503)) ([700b397](https://github.com/mrwogu/promptscript/commit/700b39728ebfebad0a10c6690a9d0999cfbf626d))
* **cli:** do not call files up to date when the mode differs ([#1509](https://github.com/mrwogu/promptscript/issues/1509)) ([4c70966](https://github.com/mrwogu/promptscript/commit/4c70966875491f22ac38a2042654dad13ded0cc0))
* **cli:** leave linked skill folders as they are ([#1500](https://github.com/mrwogu/promptscript/issues/1500)) ([a626430](https://github.com/mrwogu/promptscript/commit/a6264300c261a7aa69b9c3a2384fec467d635f83))
* **cli:** name what still needs the old folder after a migration ([#1540](https://github.com/mrwogu/promptscript/issues/1540)) ([de3ba06](https://github.com/mrwogu/promptscript/commit/de3ba0668cabb2fbcfc3f2989982e3fc3f8c7591))
* **cli:** read an argument with a separator as one word in a migration ([#1545](https://github.com/mrwogu/promptscript/issues/1545)) ([4b7eec1](https://github.com/mrwogu/promptscript/commit/4b7eec1981761ce4c35339d2ea5ab35e190d8353))
* **cli:** recognise generated files by their header only ([#1524](https://github.com/mrwogu/promptscript/issues/1524)) ([3778742](https://github.com/mrwogu/promptscript/commit/3778742d296df414b5fe2c0f505c196b99c0818c))
* **cli:** write nothing into the folder of an installed skill ([#1525](https://github.com/mrwogu/promptscript/issues/1525)) ([fddc0df](https://github.com/mrwogu/promptscript/commit/fddc0df4c1c7b545dcb8994d6daad2405bb7a78f))
* **codex:** warn with the uncut size when AGENTS.md is truncated ([#1479](https://github.com/mrwogu/promptscript/issues/1479)) ([c08268e](https://github.com/mrwogu/promptscript/commit/c08268ec22ecfcacfbe91d580a53403d61e7cbee))
* **core:** do not warn about the short AGENTS.md of github ([#1494](https://github.com/mrwogu/promptscript/issues/1494)) ([81aac3b](https://github.com/mrwogu/promptscript/commit/81aac3b603260f4e53d90750cb9b77ef39c4c11b)), refs [#1464](https://github.com/mrwogu/promptscript/issues/1464)
* **core:** do not warn when another target keeps the same main file ([#1528](https://github.com/mrwogu/promptscript/issues/1528)) ([d87a62a](https://github.com/mrwogu/promptscript/commit/d87a62a434afb964d138117f74c8b172e6af446a))
* **core:** keep files with the old quote line as sources ([#1543](https://github.com/mrwogu/promptscript/issues/1543)) ([1e0e48b](https://github.com/mrwogu/promptscript/commit/1e0e48b6e78b6bfad28c9b24ce298e62db6cdce2))
* **core:** leave out only files with a generated header as sources ([#1537](https://github.com/mrwogu/promptscript/issues/1537)) ([65ae117](https://github.com/mrwogu/promptscript/commit/65ae117617eb98e563fd46b8ecc812785680eaaa))
* **core:** limit the text which templates can make ([#1510](https://github.com/mrwogu/promptscript/issues/1510)) ([0da7cfe](https://github.com/mrwogu/promptscript/commit/0da7cfea3a1f5c90458dcbc14f0e4030d7183cf4))
* **core:** name the file whose value is used in the history ([#1533](https://github.com/mrwogu/promptscript/issues/1533)) ([50de650](https://github.com/mrwogu/promptscript/commit/50de6503348409c4d516e77154cd68aafa77f202))
* **core:** tell the right history in prs explain ([#1504](https://github.com/mrwogu/promptscript/issues/1504)) ([8879c65](https://github.com/mrwogu/promptscript/commit/8879c65882cb8632a83cd6b7744eab72bcfdc7aa))
* **formatters:** keep both architecture parts of the context ([#1531](https://github.com/mrwogu/promptscript/issues/1531)) ([47b1981](https://github.com/mrwogu/promptscript/commit/47b1981fa170fbcabc727e85ac1794aeb68bc93a)), refs [#1499](https://github.com/mrwogu/promptscript/issues/1499)
* **formatters:** keep skill references out of project.mdc ([#1495](https://github.com/mrwogu/promptscript/issues/1495)) ([1417576](https://github.com/mrwogu/promptscript/commit/1417576355e6694e100afb243c9a1cdbb7687d17))
* **formatters:** match the Cursor Shell tool in terminal hooks ([#1526](https://github.com/mrwogu/promptscript/issues/1526)) ([dc6cdb5](https://github.com/mrwogu/promptscript/commit/dc6cdb571d88419b2c7149d5d02f756369c1f2f2))
* **parser:** point to the field which has no colon ([#1512](https://github.com/mrwogu/promptscript/issues/1512)) ([ca1e1bf](https://github.com/mrwogu/promptscript/commit/ca1e1bf36b9c0903136dfeb1a0a2c1e27923b9ee))
* **playground:** do not double a colon or brace on the next line ([#1505](https://github.com/mrwogu/promptscript/issues/1505)) ([a7b38d5](https://github.com/mrwogu/promptscript/commit/a7b38d5bb44f3b2a8737f9676a26ae36c21b0c0c))
* **playground:** keep text typed while connecting to a server ([#1489](https://github.com/mrwogu/promptscript/issues/1489)) ([f9ae61b](https://github.com/mrwogu/promptscript/commit/f9ae61b8132d9d26d24b1cf8e0e249672c511797))
* **resolver:** give a nested repository its own vendor folder ([#1456](https://github.com/mrwogu/promptscript/issues/1456)) ([ae4ffe2](https://github.com/mrwogu/promptscript/commit/ae4ffe2f2084411a5b44a5920c235111cc4d053f))
* **resolver:** match skill ignore patterns in linear time ([#1507](https://github.com/mrwogu/promptscript/issues/1507)) ([0452db9](https://github.com/mrwogu/promptscript/commit/0452db9a6656cea4b0a40e9e034701956b2b6c3d))
* **resolver:** name the field and not its value in messages ([#1514](https://github.com/mrwogu/promptscript/issues/1514)) ([c2ef958](https://github.com/mrwogu/promptscript/commit/c2ef958af2ad0d3ca594b0c48c9eeffb76952ede))
* **resolver:** read small skill and vendor files as regular files ([#1502](https://github.com/mrwogu/promptscript/issues/1502)) ([7f8d070](https://github.com/mrwogu/promptscript/commit/7f8d070478943dbf48b2c6d50ddbbb2fe67e42ad))
* **resolver:** warn when a quoted imported skill flag is not kept ([#1478](https://github.com/mrwogu/promptscript/issues/1478)) ([1864ba2](https://github.com/mrwogu/promptscript/commit/1864ba2503274f92ea0bd11e12f5d389cc937f7b))


### Performance Improvements

* **core:** copy the children of a value once ([#1506](https://github.com/mrwogu/promptscript/issues/1506)) ([5c69d4b](https://github.com/mrwogu/promptscript/commit/5c69d4be4cf9bf243ecebe626475d7d9af6101f0))
* **core:** match patterns in linear time ([#1521](https://github.com/mrwogu/promptscript/issues/1521)) ([f3b02e4](https://github.com/mrwogu/promptscript/commit/f3b02e49ff361501c7d608b83d940526788c8428))

## [2.0.2](https://github.com/mrwogu/promptscript/compare/v2.0.1...v2.0.2) (2026-12-31)


### Bug Fixes

* **cli:** leave installed skills as they are ([#1493](https://github.com/mrwogu/promptscript/issues/1493)) ([568a39e](https://github.com/mrwogu/promptscript/commit/568a39e2e70c16f24fe0b477f060fd3d9c05f233))

## [2.0.1](https://github.com/mrwogu/promptscript/compare/v2.0.0...v2.0.1) (2026-12-30)


### Bug Fixes

* **cli:** accept other line endings in compile --check ([#1450](https://github.com/mrwogu/promptscript/issues/1450)) ([8c33190](https://github.com/mrwogu/promptscript/commit/8c331906f2cb91be8f76080e84639f489f7eede0)), refs [#1436](https://github.com/mrwogu/promptscript/issues/1436)
* **cli:** print the suggestion of an error in prs diff ([#1476](https://github.com/mrwogu/promptscript/issues/1476)) ([579de68](https://github.com/mrwogu/promptscript/commit/579de68b7da0d361132a8386ba41f3c78c001175))
* **cli:** retry a refused rename on Windows ([#1473](https://github.com/mrwogu/promptscript/issues/1473)) ([9415547](https://github.com/mrwogu/promptscript/commit/9415547f0ee0a4d727d1bd6f8c4e6b0e8b14419c))
* **resolver:** keep executable bits of discovered skill files ([#1451](https://github.com/mrwogu/promptscript/issues/1451)) ([8f216ff](https://github.com/mrwogu/promptscript/commit/8f216ffe7ac7b03123961e4e4aa1193a38a58ad1)), refs [#1402](https://github.com/mrwogu/promptscript/issues/1402)

## [2.0.0](https://github.com/mrwogu/promptscript/compare/v1.30.1...v2.0.0) (2026-12-30)


### ⚠ BREAKING CHANGES

* **cli:** values of environment variables in the registry config are sent only to trusted hosts. These are github.com, gitlab.com, bitbucket.org, dev.azure.com and the hosts of your user or system config. For a registry on another host add it to `trustedRegistryHosts` in `~/.promptscript/config.yaml`, or set `PROMPTSCRIPT_TRUSTED_REGISTRY_HOSTS` in CI.
* **resolver:** when the address of a Git registry has a login and the server redirects it, the command stops. Write the new address into the config.
* **cli:** `prs pull` refuses an `inherit` path with a login, and one whose branch or tag looks like a host. Set the login under `registry`, and the branch with `--branch` or `registry.git.ref`. An SSH address with a password in it is refused too, use an SSH key.
* **resolver:** a file, skill or folder of the project which is a link to a place outside its Git repository stops `prs compile` and `prs validate`. Copy the file into the project, or put it into a registry folder. A path which leaves its namespace with `..` is refused too.
* **cli:** `prs import`, `prs lock`, `prs update`, `prs pull`, `prs skills`, `prs registry add` and `prs registry publish` stop at a link which leads out of the project or the registry. Replace the link with a file or a folder. `prs pull` does not write through any link in `.promptscript/.inherited`.
* **cli:** `prs pull` stops at a link which leads out of the registry folder, and `prs init` skips such a manifest. Copy the file into the registry folder.
* **resolver:** a file of a registry or of another repository can import only a repository which the project knows, from `registries`, from its default registry, from an import of a project file or from the lockfile. The error prints the entry to add under `registries`.
* **cli:** `prs lock` fails when a registry file asks for a commit of a repository which is imported without a version elsewhere. Write the version in a use statement of your project.
* **resolver:** a project which adds, changes or removes a frontmatter key such as `hooks`, `metadata` or `model` of a skill with `sealed: true` does not compile any more. Remove the key, or give your skill another name. `references`, `requires`, `scripts`, `params`, `inputs`, `outputs` and `examples` stay open. A list in `sealed` seals only what it names.
* **resolver:** from syntax 1.5.0 an inherit statement below a use statement stops when both give a `SKILL.md` skill with the same name and the two are not equal. Rename one skill, or remove one of the two statements.
* **validator:** `layer-boundary`, `property-protection` and `registry-allowlist` know a file by the place it was read from, so `prs validate` can give new findings. A folder of the project which is named like a registry does not count as one any more.
* **validator:** `property-protection` reports also a change by an override, by a skills block, by a phase and by a `SKILL.md` of the project, so `prs validate` can give new findings. A finding with the severity warning fails with `--strict`.
* **validator:** a `targetPattern` which negates with `!`, or has braces around one name, is an error. List what to protect.
* **resolver:** disable-model-invocation: true and user-invocable: false of an imported skill stay when a SKILL.md of the project replaces it. Write the other value in your file to open it.
* **formatters:** The targets opencode, openclaw, pi, mistral-vibe, openhands, mux, neovate, pochi and kode write AGENTS.md. Delete the old file by hand, or set output of the target to keep it.
* **formatters:** The openclaw target writes skills to .agents/skills. Delete .openclaw/skills by hand.
* **formatters:** The gemini target writes SKILL.md, not skill.md. On a Mac rename the file for Git too, with git mv.
* **compiler:** When two targets write a different AGENTS.md, factory and grok win over the shared file in every order.
* **resolver:** errors of the resolver which were all PS2000 have their own code now: PS1003, PS2001, PS2004 to PS2006 and PS2010 to PS2013.
* **cli:** `prs compile` stops, also with `--force`, when an existing settings or hooks file has a `hooks` value which is not an object, an `env` or `enabledPlugins` value which is not an object while the config sets this key, or an event which is not a list while the config has a hook for it. Before, the value in the file was replaced and lost, for a wrong `hooks` value only with `--force`, and then with the whole file. Fix the value in the file. `null` counts as absent.
* **resolver:** the generated skill has the fields of the .prs file for a skill with a SKILL.md. Factory skills with a SKILL.md have allowed-tools.
* **resolver:** a skill can lose a tool of its SKILL.md when an inherited or used file removes it.
* **core:** a project with such a block can now fail with "Duplicate skill name(s) detected", and the text of a composed skill can change.
* **resolver:** a skill with a SKILL.md and phases can have more tools without a question than before. Check the allowed-tools of the output.
* **resolver:** a listed file which does not exist, two different files for one output path, and a file and a folder with the same output path stop the compilation. prs compile writes new files for skills with references.
* **cli:** `prs compile` writes `.promptscript-generated.json` in the output directory. Commit it with the generated files, or set `output.manifest: false`. `prs compile --check` fails while it is missing. At the first compile a JSON file or a skill resource which differs from the output is refused, check it and run `prs compile --force` once.
* **formatters:** the limits of `maxThreads` and `maxDepth` start to apply. `agentsFile` is not written to `.codex/config.toml`, set `output` of the `codex` target to write a file such as `AGENTS.override.md`.
* **validator:** PS005 is an error for a blocked phrase in a file under references/, or in a .md, .mdx or .txt file of a skill, also of an imported one. Rephrase the text, or allow it with validation.allowedPatterns, or with validation.excludes for an imported skill.
* **resolver:** the output loses the file of a removed reference, and a skill with phases which is larger than 256 KB with its SKILL.md is an error.
* **core:** a name in the output of a prompt has only letters, digits and underscores and does not start with a digit. Rename other names, for example refund-amount to refund_amount, also in the code which reads the answer of the model.
* **formatters:** a Claude agent which names a server with enabledTools needs a tools list which names the server, or it gets no tool of it.
* **cli:** a config with a variable in place of a list or a map, such as validation: ${VALIDATION}, is an error now. Before, some of these keys were ignored without a message.
* **resolver:** a project which imports a skill and has a registry skill with the same name gets the text of the imported file.
* **resolver:** A local SKILL.md with frontmatter replaces all frontmatter of an imported or inherited skill with the same name. Before, the output mixed the two files. A missing required parameter is now also an error for an imported skill file which is not named SKILL.md and for an imported skill whose body a .prs file replaces. The description of a .prs file is used in both cases. The upgrade guide has the details.
* **formatters:** the codex target writes MCP servers to .codex/config.toml and no longer to .codex/mcp.json. A config.toml written by hand stops the compile when the project has MCP servers for codex, and prs compile --force replaces the whole file, so save your own settings first.
* **validator:** a plugin version without quotes is an error now. Write `version: "1.0.0"`.
* **formatters:** PS035 reports new errors for the MCP servers of agents and for env values which are a list or null. Factory droids and GitHub agents no longer get a server which their entry limits or disables, and a Claude agent can lose tools which its MCP limits deny. The upgrade guide has the details.
* **compiler:** these files get a marker comment. A file of an earlier release which differs from what compile writes now is not taken over, check it and run `prs compile --force`.
* **formatters:** a grok target without `version` writes CLAUDE.md and the skill files too, not only AGENTS.md. Set `version: simple` to keep the old output.
* **cli:** compile stops when the config has settings.permissions and the permissions in your settings file are not an object, or a rule list there cannot be joined. Before, they were replaced and lost. The rules of the file and of the config are joined now, so a rule which you remove from the config must be removed from the file too.
* **resolver:** phases of an inline @use no longer go into inherited or imported skills which the block does not name. Name the skill in the block, for example `review: {}`, to keep them.
* **resolver:** the statements of a file from a Git registry (`@use`, `@inherit`, `@extend`, `@override`, inline `@use`) are resolved now. Errors in such files appear, and the output has the blocks which they import. `prs lock` writes one version per repository, also for repositories which registry files import and for the entries in `builds`.
* **resolver:** a SKILL.md of the project which changes or leaves out a property that an imported file seals, or an inherited file which changes it, stops the compilation. Write the sealed value in the SKILL.md, remove the file or give your skill another name. A skill which only your own files seal can still be changed by your own SKILL.md or an inherited file.
* **core:** a project whose local skill changes a sealed property of an inherited or imported skill does not compile any more. Remove the property from the local skill or rename the skill.
* **resolver:** keep the source of merged skill references ([#1171](https://github.com/mrwogu/promptscript/issues/1171))
* **cli:** some changes can stop a project which worked with 1.29, read the [upgrade guide](https://getpromptscript.dev/guides/upgrade-1-29-to-2-0/) before you update. No registry token is sent over `http://` any more. Some projects must run `prs lock` once, or CI fails. `prs validate` and `prs check` now check the universal directory too. Fields which an `@extend` writes into a text-only value are an error. A version in an import path cannot follow a `/`, and import paths are checked at syntax 1.6.0 and later too.
* **resolver:** github.com/owner/repo/@main is the folder @main, not the branch main. Write github.com/owner/repo@main for the branch.
* **resolver:** keep the fields which an @extend adds to a text ([#1092](https://github.com/mrwogu/promptscript/issues/1092))
* **cli:** read the universal directory in validate and check ([#1076](https://github.com/mrwogu/promptscript/issues/1076))
* **resolver:** send registry tokens only over https ([#996](https://github.com/mrwogu/promptscript/issues/996))

### Features

* **cli:** add prs diff --check, PS045 upgrade note, safer lock break ([#826](https://github.com/mrwogu/promptscript/issues/826)) ([5afc9ce](https://github.com/mrwogu/promptscript/commit/5afc9ce03ffd2df48de96f20dcea499d2729ffa8))
* **cli:** send registry variables only to trusted hosts ([1637dd8](https://github.com/mrwogu/promptscript/commit/1637dd8bc292777a31c8930d00c7d95266686f7f))
* **cli:** write the generated files manifest by default ([2d7dcb7](https://github.com/mrwogu/promptscript/commit/2d7dcb7c9a95041328729aaab8dbb103b46aba7c)), refs [#1231](https://github.com/mrwogu/promptscript/issues/1231) [#1264](https://github.com/mrwogu/promptscript/issues/1264)
* **core:** add the current models to the catalog ([#1318](https://github.com/mrwogu/promptscript/issues/1318)) ([42d5391](https://github.com/mrwogu/promptscript/commit/42d5391eec255cc877cd8fe9ea1b4ece5a68bd8d))
* **formatters:** add user-prompt-submit hook event ([#825](https://github.com/mrwogu/promptscript/issues/825)) ([9acba7b](https://github.com/mrwogu/promptscript/commit/9acba7bcd66775e9f7a62cdb618cc68373b3f7cd))
* **parser:** add longer fences for text blocks ([#901](https://github.com/mrwogu/promptscript/issues/901)) ([57e67bd](https://github.com/mrwogu/promptscript/commit/57e67bdc5ba50d402186653fe7ad6d18d5b1ac67))
* **playground:** ask before a link connects to another computer ([90b74dc](https://github.com/mrwogu/promptscript/commit/90b74dc4323b02880cc9b9814e5b71f711ac96aa))
* **playground:** show output by owner, explain replaced files ([#832](https://github.com/mrwogu/promptscript/issues/832)) ([7b04073](https://github.com/mrwogu/promptscript/commit/7b04073421432ee7a0847a79be1d9da072657e5d))
* **validator:** warn on sampling params the model rejects ([#821](https://github.com/mrwogu/promptscript/issues/821)) ([3e72dce](https://github.com/mrwogu/promptscript/commit/3e72dce11ed120edf16f42b006bf2f21dea078b3)), refs [#582](https://github.com/mrwogu/promptscript/issues/582)


### Bug Fixes

* **browser-compiler:** drop need for process.cwd in paths ([#1222](https://github.com/mrwogu/promptscript/issues/1222)) ([0515017](https://github.com/mrwogu/promptscript/commit/0515017e7e44736c624feb828b45fe4777670c1e)), refs [#1221](https://github.com/mrwogu/promptscript/issues/1221)
* **ci:** chain several new releases of one family in models:drift ([#1325](https://github.com/mrwogu/promptscript/issues/1325)) ([7727b1a](https://github.com/mrwogu/promptscript/commit/7727b1a586f08fde0e29dbb367a4172d20900842)), refs [#1323](https://github.com/mrwogu/promptscript/issues/1323)
* **ci:** rerun tests when a file they read changes ([#960](https://github.com/mrwogu/promptscript/issues/960)) ([80e5a2b](https://github.com/mrwogu/promptscript/commit/80e5a2b461705a0e432f7eb3ec7512d176b3c104))
* **cli:** add no second hook next to an own gemini or cursor hook ([#1415](https://github.com/mrwogu/promptscript/issues/1415)) ([f969b2a](https://github.com/mrwogu/promptscript/commit/f969b2a3d7e95baf929d09189c34b983df786279))
* **cli:** check only the executable bit and share the ownership rule ([#887](https://github.com/mrwogu/promptscript/issues/887)) ([94735fd](https://github.com/mrwogu/promptscript/commit/94735fd09114323adcacc2bfbe6422cb59f7c395))
* **cli:** check the generation marker in compile and diff ([#876](https://github.com/mrwogu/promptscript/issues/876)) ([07d805d](https://github.com/mrwogu/promptscript/commit/07d805ddbef9cf3630c33173dd605d7aa309a6ac))
* **cli:** do not fail when another compile wrote a file first ([#1413](https://github.com/mrwogu/promptscript/issues/1413)) ([19bf7ae](https://github.com/mrwogu/promptscript/commit/19bf7ae4757bfd222f50bc2fc833262f2e3d4153))
* **cli:** do not read generated skills back as sources ([#928](https://github.com/mrwogu/promptscript/issues/928)) ([636e84f](https://github.com/mrwogu/promptscript/commit/636e84f13af5161dc3a359f6fcf01d813dcf3384))
* **cli:** do not write through links out of the project ([1637dd8](https://github.com/mrwogu/promptscript/commit/1637dd8bc292777a31c8930d00c7d95266686f7f))
* **cli:** explain the refusal of a generated JSON file ([#1232](https://github.com/mrwogu/promptscript/issues/1232)) ([df4c55a](https://github.com/mrwogu/promptscript/commit/df4c55a9d00be6a9cec5fd48d6d5ee6e23336910))
* **cli:** fail diff --check on a stale file which compile keeps ([#1431](https://github.com/mrwogu/promptscript/issues/1431)) ([0080756](https://github.com/mrwogu/promptscript/commit/0080756043b4591b9c8ab797aa25ab09da085e05)), refs [#1409](https://github.com/mrwogu/promptscript/issues/1409)
* **cli:** follow inline skill imports in prs lock ([#1263](https://github.com/mrwogu/promptscript/issues/1263)) ([5aff2c6](https://github.com/mrwogu/promptscript/commit/5aff2c65ea2d4c6f3662db2788fd3f7b69a30ecf)), refs [#1239](https://github.com/mrwogu/promptscript/issues/1239)
* **cli:** hide resolver keys in prs explain ([#1170](https://github.com/mrwogu/promptscript/issues/1170)) ([e191c75](https://github.com/mrwogu/promptscript/commit/e191c7549a22d8d999289f5176122509e918ed12))
* **cli:** hide the login of an alias in the JSON of registry list ([1637dd8](https://github.com/mrwogu/promptscript/commit/1637dd8bc292777a31c8930d00c7d95266686f7f))
* **cli:** keep a generated file while another build writes it ([#1443](https://github.com/mrwogu/promptscript/issues/1443)) ([db6a88a](https://github.com/mrwogu/promptscript/commit/db6a88a10ac4a5ecb55c62697d609a310442925b))
* **cli:** keep a skill source moved into a target directory ([#1438](https://github.com/mrwogu/promptscript/issues/1438)) ([e56eac7](https://github.com/mrwogu/promptscript/commit/e56eac7d643b94f9a9f0d17125c5dbd4f4f1a745))
* **cli:** keep an empty output folder which is in use ([#1426](https://github.com/mrwogu/promptscript/issues/1426)) ([2e1c9ef](https://github.com/mrwogu/promptscript/commit/2e1c9efb7b9d105a1d1865e2733d269335863f71)), refs [#1412](https://github.com/mrwogu/promptscript/issues/1412)
* **cli:** keep file text out of YAML errors of the config ([#974](https://github.com/mrwogu/promptscript/issues/974)) ([d02e0d6](https://github.com/mrwogu/promptscript/commit/d02e0d64e9116295c9ab1d019c580e44de3d0efb))
* **cli:** keep logins of import paths out of messages ([1637dd8](https://github.com/mrwogu/promptscript/commit/1637dd8bc292777a31c8930d00c7d95266686f7f))
* **cli:** keep moved and copied skill sources ([#1002](https://github.com/mrwogu/promptscript/issues/1002)) ([fb021a8](https://github.com/mrwogu/promptscript/commit/fb021a8e448bf1db8ed032ee5725a98d66c0bbc2))
* **cli:** keep output.header out of JSON and other data files ([#1289](https://github.com/mrwogu/promptscript/issues/1289)) ([fc6b07b](https://github.com/mrwogu/promptscript/commit/fc6b07b59663402a7c08713ceb7deae016e1d7d7)), refs [#1285](https://github.com/mrwogu/promptscript/issues/1285)
* **cli:** keep own hooks on prs hooks uninstall ([#1397](https://github.com/mrwogu/promptscript/issues/1397)) ([fe06cac](https://github.com/mrwogu/promptscript/commit/fe06cac97f26c9dcb44e79d938810fd3c8e0cf3b))
* **cli:** keep registry credentials out of the lockfile ([#973](https://github.com/mrwogu/promptscript/issues/973)) ([40ffba7](https://github.com/mrwogu/promptscript/commit/40ffba7815d3f4873ce538bcddb8fcaab48a998e))
* **cli:** keep the login of the user config out of a new project ([1637dd8](https://github.com/mrwogu/promptscript/commit/1637dd8bc292777a31c8930d00c7d95266686f7f))
* **cli:** keep the permission rules of an existing settings.json ([eb7a407](https://github.com/mrwogu/promptscript/commit/eb7a4079e3900934dff3cde8eb85a7fc5ea2baa2)), refs [#1256](https://github.com/mrwogu/promptscript/issues/1256)
* **cli:** let --strict pass when targets write the same file ([f4911bd](https://github.com/mrwogu/promptscript/commit/f4911bd755bee10575fa2531bec3697b1cabc8e7))
* **cli:** let prs check read imports behind a linked entry ([#1432](https://github.com/mrwogu/promptscript/issues/1432)) ([5892ebf](https://github.com/mrwogu/promptscript/commit/5892ebf4c4171568a4eb37e6e5ce8bbf1ab33b1e)), refs [#1423](https://github.com/mrwogu/promptscript/issues/1423)
* **cli:** match diff lines by content instead of index ([#1330](https://github.com/mrwogu/promptscript/issues/1330)) ([0a655f4](https://github.com/mrwogu/promptscript/commit/0a655f44ec5fd6ea5d0db36355846757b77ab7aa)), refs [#1306](https://github.com/mrwogu/promptscript/issues/1306)
* **cli:** name allow rules which are only in settings.json ([#1346](https://github.com/mrwogu/promptscript/issues/1346)) ([257d9cd](https://github.com/mrwogu/promptscript/commit/257d9cd23706f4eecc11b1e2881436cb04c3d86f))
* **cli:** name each syntax version that validate --fix skips ([#1294](https://github.com/mrwogu/promptscript/issues/1294)) ([1a85c44](https://github.com/mrwogu/promptscript/commit/1a85c44748b0fc60e4dd7b06a6eb3e3e7611fa2c)), refs [#1293](https://github.com/mrwogu/promptscript/issues/1293) [#1175](https://github.com/mrwogu/promptscript/issues/1175)
* **cli:** name the variable and the Grok version in config errors ([#1371](https://github.com/mrwogu/promptscript/issues/1371)) ([a7eaecf](https://github.com/mrwogu/promptscript/commit/a7eaecf606432dd2cd10819950ace20f680ad312)), refs [#1367](https://github.com/mrwogu/promptscript/issues/1367) [#1368](https://github.com/mrwogu/promptscript/issues/1368)
* **cli:** parse config before env values, no local paths in headers ([#823](https://github.com/mrwogu/promptscript/issues/823)) ([d307ba2](https://github.com/mrwogu/promptscript/commit/d307ba2261815ef9bc12c40ef4d68045db2b9c7e))
* **cli:** place the new skill import right in rare layouts ([#980](https://github.com/mrwogu/promptscript/issues/980)) ([c1be337](https://github.com/mrwogu/promptscript/commit/c1be3377c96eec4582f1891cd143c612ac2d4224))
* **cli:** print the resolver errors in prs inspect ([#1126](https://github.com/mrwogu/promptscript/issues/1126)) ([d51bf52](https://github.com/mrwogu/promptscript/commit/d51bf521fe548389faccf0c9c56f6758e1381ccd))
* **cli:** read a registry folder by the same rules in pull and init ([1637dd8](https://github.com/mrwogu/promptscript/commit/1637dd8bc292777a31c8930d00c7d95266686f7f))
* **cli:** read imports from the parser in skills and migrate ([#947](https://github.com/mrwogu/promptscript/issues/947)) ([1a24233](https://github.com/mrwogu/promptscript/commit/1a242339d82239d381d5aafc935f5521ba799d05))
* **cli:** read the universal directory in validate and check ([#1076](https://github.com/mrwogu/promptscript/issues/1076)) ([dba06b7](https://github.com/mrwogu/promptscript/commit/dba06b74149ca0b8ab8e9efb01b248cff0b333ec))
* **cli:** remove dropped hooks from a settings file ([#1440](https://github.com/mrwogu/promptscript/issues/1440)) ([2c7a221](https://github.com/mrwogu/promptscript/commit/2c7a221cefd8f8dd85b87710222a9de2c18363cf)), refs [#1291](https://github.com/mrwogu/promptscript/issues/1291)
* **cli:** report a broken config in validate --fix ([#1373](https://github.com/mrwogu/promptscript/issues/1373)) ([2f1887b](https://github.com/mrwogu/promptscript/commit/2f1887b23d64d363e064651f3d060d5b39cae173)), refs [#1372](https://github.com/mrwogu/promptscript/issues/1372)
* **cli:** say when a registry file decides the version ([1637dd8](https://github.com/mrwogu/promptscript/commit/1637dd8bc292777a31c8930d00c7d95266686f7f))
* **cli:** say why a settings file cannot be merged and keep its hooks ([2e08d92](https://github.com/mrwogu/promptscript/commit/2e08d92e0feee459c531fe64d9b38d82285c2fd4)), refs [#1260](https://github.com/mrwogu/promptscript/issues/1260) [#1269](https://github.com/mrwogu/promptscript/issues/1269) [#1292](https://github.com/mrwogu/promptscript/issues/1292) [#1343](https://github.com/mrwogu/promptscript/issues/1343)
* **cli:** show changed line endings as one note in prs diff ([#1342](https://github.com/mrwogu/promptscript/issues/1342)) ([4c8dff6](https://github.com/mrwogu/promptscript/commit/4c8dff69b38fdf688e59326fe9e3a1e4f7342105)), refs [#1340](https://github.com/mrwogu/promptscript/issues/1340)
* **cli:** show removed and added lines in short prs diff ([#1350](https://github.com/mrwogu/promptscript/issues/1350)) ([0d5386a](https://github.com/mrwogu/promptscript/commit/0d5386afbad66f2693c232849def162228d18615)), refs [#1341](https://github.com/mrwogu/promptscript/issues/1341)
* **cli:** show resolver warnings in codeowners and explain ([#1069](https://github.com/mrwogu/promptscript/issues/1069)) ([5bd28e4](https://github.com/mrwogu/promptscript/commit/5bd28e49279e926724bf662c8d1fdb6537caf739))
* **cli:** show resolver warnings in validate and check ([#1062](https://github.com/mrwogu/promptscript/issues/1062)) ([8c926bc](https://github.com/mrwogu/promptscript/commit/8c926bcfd05c177a565366a533a21821fee51fe8))
* **cli:** show the code of an error in prs validate ([#1324](https://github.com/mrwogu/promptscript/issues/1324)) ([2fbe011](https://github.com/mrwogu/promptscript/commit/2fbe011bc0dc8fbd847a7336b2d9394c1cf5cce4)), refs [#1322](https://github.com/mrwogu/promptscript/issues/1322)
* **cli:** skip non-semver syntax versions during validate --fix ([#930](https://github.com/mrwogu/promptscript/issues/930)) ([b87b3da](https://github.com/mrwogu/promptscript/commit/b87b3da24b0766136ff5ed725ebbffcc7fedd4c1))
* **cli:** treat stale files with CRLF line endings as unchanged ([#1433](https://github.com/mrwogu/promptscript/issues/1433)) ([22e9452](https://github.com/mrwogu/promptscript/commit/22e9452c4b192c1cf0ed6b2c4b840ceec0606b5e)), refs [#1428](https://github.com/mrwogu/promptscript/issues/1428)
* **cli:** use one environment for the Git commands of the CLI ([#1252](https://github.com/mrwogu/promptscript/issues/1252)) ([9f955a2](https://github.com/mrwogu/promptscript/commit/9f955a27562df7106813ebd25f29ec330036d07f)), refs [#1251](https://github.com/mrwogu/promptscript/issues/1251)
* **cli:** work in a project behind a symbolic link ([#1345](https://github.com/mrwogu/promptscript/issues/1345)) ([67b9c72](https://github.com/mrwogu/promptscript/commit/67b9c72f6782f31f1e113fa44246ba52b4216794)), refs [#1298](https://github.com/mrwogu/promptscript/issues/1298)
* **cli:** write a real restriction in the prs init template ([#1334](https://github.com/mrwogu/promptscript/issues/1334)) ([50f554d](https://github.com/mrwogu/promptscript/commit/50f554d1701b6df77c92e411c08d9316049bdd7e))
* **cli:** write the seed restriction as something never to do ([#1355](https://github.com/mrwogu/promptscript/issues/1355)) ([b9de29a](https://github.com/mrwogu/promptscript/commit/b9de29ac3055b1b8dc0d565df7300559840967f7)), refs [#1353](https://github.com/mrwogu/promptscript/issues/1353)
* **compiler:** choose the shared AGENTS.md by its content, not by the order ([f4911bd](https://github.com/mrwogu/promptscript/commit/f4911bd755bee10575fa2531bec3697b1cabc8e7))
* **compiler:** keep the suggestion of a validation error ([#1403](https://github.com/mrwogu/promptscript/issues/1403)) ([a6abde4](https://github.com/mrwogu/promptscript/commit/a6abde4a4124a6646f8bf7af1de18e4421c9e629)), refs [#1395](https://github.com/mrwogu/promptscript/issues/1395)
* **compiler:** mark the generated TOML files of Codex and Gemini ([2d7dcb7](https://github.com/mrwogu/promptscript/commit/2d7dcb7c9a95041328729aaab8dbb103b46aba7c)), refs [#1218](https://github.com/mrwogu/promptscript/issues/1218)
* **compiler:** mark the rules files which have no .md extension ([#1315](https://github.com/mrwogu/promptscript/issues/1315)) ([b9d7fb2](https://github.com/mrwogu/promptscript/commit/b9d7fb23de2e6292ee75de23084ce142aaf2a377)), refs [#1284](https://github.com/mrwogu/promptscript/issues/1284)
* **core:** accept equal definitions of a skill name in both resolvers ([#1225](https://github.com/mrwogu/promptscript/issues/1225)) ([e3f3ef9](https://github.com/mrwogu/promptscript/commit/e3f3ef9240bd4a4c717c1ab97b20c47e80fd1cdc)), refs [#1224](https://github.com/mrwogu/promptscript/issues/1224)
* **core:** apply sealed when a skill is merged by name ([#1195](https://github.com/mrwogu/promptscript/issues/1195)) ([f241c51](https://github.com/mrwogu/promptscript/commit/f241c51f9e32a2a38e411f844f1d67c7bb902545))
* **core:** fix leftovers of joined values and extend history ([#1201](https://github.com/mrwogu/promptscript/issues/1201)) ([61dad1f](https://github.com/mrwogu/promptscript/commit/61dad1f7cfad18061e4f64028e0165272a845ca8))
* **core:** give a dash entry next to a text its own line ([#1200](https://github.com/mrwogu/promptscript/issues/1200)) ([52b85ec](https://github.com/mrwogu/promptscript/commit/52b85ecd133864a33cabeccfc1890ace79bf68cb))
* **core:** give a dash entry over a text its own line ([#1299](https://github.com/mrwogu/promptscript/issues/1299)) ([34f5035](https://github.com/mrwogu/promptscript/commit/34f5035dc1a2de04fe15bcda701232db450723d6))
* **core:** give a merged field the line of its own statement ([#1061](https://github.com/mrwogu/promptscript/issues/1061)) ([d356f35](https://github.com/mrwogu/promptscript/commit/d356f35a4fd7bdbc49ae5534ce153e713eede1f4))
* **core:** give findings in composed skills the right line ([#1142](https://github.com/mrwogu/promptscript/issues/1142)) ([6609270](https://github.com/mrwogu/promptscript/commit/6609270ce896eab9a7acf98ef639b891a25f402b))
* **core:** give list entries next to items the line of their statement ([#1109](https://github.com/mrwogu/promptscript/issues/1109)) ([c77e11d](https://github.com/mrwogu/promptscript/commit/c77e11d48e84df27e94211592c9e3bf9c1d75e74))
* **core:** handle a skills block with a text like one without ([17786ee](https://github.com/mrwogu/promptscript/commit/17786ee99d59ea2ef3123739ac12dd297c2c7ce3)), refs [#1308](https://github.com/mrwogu/promptscript/issues/1308)
* **core:** insert a drafted model after the whole last entry ([#954](https://github.com/mrwogu/promptscript/issues/954)) ([5f69619](https://github.com/mrwogu/promptscript/commit/5f69619fa8df21382de150f89f96042bec1d2674))
* **core:** keep a """ list item of two equal entries once ([#1348](https://github.com/mrwogu/promptscript/issues/1348)) ([f137966](https://github.com/mrwogu/promptscript/commit/f137966e55e67b1aaa688f3d75ba5ccbf6333c2b)), refs [#1247](https://github.com/mrwogu/promptscript/issues/1247)
* **core:** keep a dash entry next to items in a skill ([#1186](https://github.com/mrwogu/promptscript/issues/1186)) ([813af12](https://github.com/mrwogu/promptscript/commit/813af12d09ba5630cc0fcf6a367b3c19dfe395f5))
* **core:** keep field marks in [@override](https://github.com/override), read all defaults ([#1174](https://github.com/mrwogu/promptscript/issues/1174)) ([3566582](https://github.com/mrwogu/promptscript/commit/35665823da01a39aaa25a6bc2a0350f213c5b744))
* **core:** keep the local line of a value which an import has too ([#1154](https://github.com/mrwogu/promptscript/issues/1154)) ([a5708c3](https://github.com/mrwogu/promptscript/commit/a5708c3aa44793c7e39ecca63e5cefd5c06a7f6b))
* **core:** keep the place where a filled parameter was written ([#1183](https://github.com/mrwogu/promptscript/issues/1183)) ([8a062c3](https://github.com/mrwogu/promptscript/commit/8a062c33e72fc716d27ac4257e041a0d08c33017))
* **core:** read a field type of the author as plain data ([#1038](https://github.com/mrwogu/promptscript/issues/1038)) ([21b5892](https://github.com/mrwogu/promptscript/commit/21b58929f7b6452b34e9e50b0b7d6418cd42d136))
* **core:** read a text block like a quoted string in more fields ([#1137](https://github.com/mrwogu/promptscript/issues/1137)) ([e14cc2c](https://github.com/mrwogu/promptscript/commit/e14cc2c53d870e6cd59fc9dd3d7fd0c6d9553c55))
* **core:** read text blocks in sealed, references and model checks ([#1152](https://github.com/mrwogu/promptscript/issues/1152)) ([8cef86f](https://github.com/mrwogu/promptscript/commit/8cef86fe1ae3bfdcfe87cbb696ab0925efb11a60))
* **core:** refuse output names which the bundle schema forbids ([#1394](https://github.com/mrwogu/promptscript/issues/1394)) ([1b9e29e](https://github.com/mrwogu/promptscript/commit/1b9e29e751898c81c13d154931601990c9f33438))
* **core:** report findings of merged texts where they are written ([#967](https://github.com/mrwogu/promptscript/issues/967)) ([235510c](https://github.com/mrwogu/promptscript/commit/235510c62f042b28d16e07454a91967d00b46ff3))
* **core:** resolve files with shared imports in short time ([#1095](https://github.com/mrwogu/promptscript/issues/1095)) ([cb821f5](https://github.com/mrwogu/promptscript/commit/cb821f56cee90cdc1cf818e39574514a249e4934))
* **core:** set antigravity default version to simple in the catalog ([#903](https://github.com/mrwogu/promptscript/issues/903)) ([a05e922](https://github.com/mrwogu/promptscript/commit/a05e92274a467d594b2f734987e25d15c6113d0d))
* **core:** show a dash entry of an [@extend](https://github.com/extend) in the history ([#1187](https://github.com/mrwogu/promptscript/issues/1187)) ([5f52fdc](https://github.com/mrwogu/promptscript/commit/5f52fdc954a133095eaeea65fa01b227aae09aa2))
* **core:** write a list for [@override](https://github.com/override) with dash entries over a list ([#1150](https://github.com/mrwogu/promptscript/issues/1150)) ([848a750](https://github.com/mrwogu/promptscript/commit/848a7509d6f739e41167e5e98b096cb8042c258b))
* **formatters:** count common indentation in columns ([#1124](https://github.com/mrwogu/promptscript/issues/1124)) ([d25262e](https://github.com/mrwogu/promptscript/commit/d25262e2aa2aa47ccbb40bac39e9e7335f583265))
* **formatters:** escape descriptions which break the frontmatter ([#1156](https://github.com/mrwogu/promptscript/issues/1156)) ([6f6681a](https://github.com/mrwogu/promptscript/commit/6f6681ad89c248d190a706311355c065e880ad28))
* **formatters:** escape globs in the frontmatter of rule files ([#1146](https://github.com/mrwogu/promptscript/issues/1146)) ([60410b4](https://github.com/mrwogu/promptscript/commit/60410b47f8abf3103b53d19d47b96744eca4ec75))
* **formatters:** escape values in TOML files and skill frontmatter ([#1160](https://github.com/mrwogu/promptscript/issues/1160)) ([3c69530](https://github.com/mrwogu/promptscript/commit/3c69530637036a0188f864330d26e44d4a9408f4))
* **formatters:** fix leftovers of joined values and history ([#1254](https://github.com/mrwogu/promptscript/issues/1254)) ([cc260f9](https://github.com/mrwogu/promptscript/commit/cc260f997036ca6670eea49bc260cff6ab08c01d))
* **formatters:** keep a heading or table in a named field ([#1182](https://github.com/mrwogu/promptscript/issues/1182)) ([4e22e40](https://github.com/mrwogu/promptscript/commit/4e22e40469f39614ff2f781629f04862049e8fcc))
* **formatters:** keep a skill frontmatter in flow style valid ([#1344](https://github.com/mrwogu/promptscript/issues/1344)) ([ace1017](https://github.com/mrwogu/promptscript/commit/ace10170e0977bacc1e59a730901de97fe03d134)), refs [#1283](https://github.com/mrwogu/promptscript/issues/1283)
* **formatters:** keep agent fields written as text blocks ([#999](https://github.com/mrwogu/promptscript/issues/999)) ([fd0c53b](https://github.com/mrwogu/promptscript/commit/fd0c53bf1ae4caaf84c7b19274542f51f907f87d))
* **formatters:** keep blocks whole in named fields and commit values ([#1216](https://github.com/mrwogu/promptscript/issues/1216)) ([0f3a0e2](https://github.com/mrwogu/promptscript/commit/0f3a0e2ff12753d0b57cc6388b717e081c827dde)), refs [#1215](https://github.com/mrwogu/promptscript/issues/1215) [#1207](https://github.com/mrwogu/promptscript/issues/1207)
* **formatters:** keep code and nested items of [@restrictions](https://github.com/restrictions) together ([#1198](https://github.com/mrwogu/promptscript/issues/1198)) ([26c0103](https://github.com/mrwogu/promptscript/commit/26c010341205336989a6446ee641a6a465bdb327))
* **formatters:** keep fences, headings and indented code as written ([#1059](https://github.com/mrwogu/promptscript/issues/1059)) ([42e4dd6](https://github.com/mrwogu/promptscript/commit/42e4dd670a1e6f472c8931040f8089f65f379d0c))
* **formatters:** keep indented code below an indented paragraph ([#1162](https://github.com/mrwogu/promptscript/issues/1162)) ([02680ab](https://github.com/mrwogu/promptscript/commit/02680abeb2edfd9a42b35dc6e15bcce18768cf54))
* **formatters:** keep limits of a top-level MCP server in agents ([af62e34](https://github.com/mrwogu/promptscript/commit/af62e34e31566b35d2f172e020579ab34c308bf3)), refs [#1274](https://github.com/mrwogu/promptscript/issues/1274)
* **formatters:** keep MCP headers and tools in agent files ([#1166](https://github.com/mrwogu/promptscript/issues/1166)) ([462652e](https://github.com/mrwogu/promptscript/commit/462652e082e9d178dc93348b82331609f31d198f))
* **formatters:** keep MCP server configs and limits of agents ([#1249](https://github.com/mrwogu/promptscript/issues/1249)) ([effe082](https://github.com/mrwogu/promptscript/commit/effe08288332a7e696300f184dcd16c4387b8dc9)), refs [#1233](https://github.com/mrwogu/promptscript/issues/1233) [#1234](https://github.com/mrwogu/promptscript/issues/1234) [#1235](https://github.com/mrwogu/promptscript/issues/1235)
* **formatters:** keep named restrictions and indentation of bodies ([#1043](https://github.com/mrwogu/promptscript/issues/1043)) ([690ecfa](https://github.com/mrwogu/promptscript/commit/690ecfa87d2a29f94642170a7070de3846c8e094))
* **formatters:** keep one copy of skill examples in a skill file ([#1364](https://github.com/mrwogu/promptscript/issues/1364)) ([2c47e80](https://github.com/mrwogu/promptscript/commit/2c47e8008cae1f8bffe9c9d044f3747545a14fad)), refs [#1363](https://github.com/mrwogu/promptscript/issues/1363) [#1366](https://github.com/mrwogu/promptscript/issues/1366)
* **formatters:** keep quotes and hyphens of a restriction ([#1056](https://github.com/mrwogu/promptscript/issues/1056)) ([b33932e](https://github.com/mrwogu/promptscript/commit/b33932e487c28eb07363ad2282cb35515fffb8ab))
* **formatters:** keep the column of code behind a tab after a marker ([#1106](https://github.com/mrwogu/promptscript/issues/1106)) ([9a49824](https://github.com/mrwogu/promptscript/commit/9a49824afddda820a160fa864610822588c59808))
* **formatters:** keep the tabs of code in a list ([#1097](https://github.com/mrwogu/promptscript/issues/1097)) ([a27677f](https://github.com/mrwogu/promptscript/commit/a27677fb3f25f3c059d2e5212828dca4f414b260))
* **formatters:** keep type names in bundles, report bad examples ([#1049](https://github.com/mrwogu/promptscript/issues/1049)) ([e6279f8](https://github.com/mrwogu/promptscript/commit/e6279f8425d6bc9f662a4a2da750b9239c35bcab))
* **formatters:** keep type names, nested lists and inline code ([#1045](https://github.com/mrwogu/promptscript/issues/1045)) ([8dc28d2](https://github.com/mrwogu/promptscript/commit/8dc28d230536fdf5de8c69b580d066910aec0df5))
* **formatters:** print a nested text with fields as its values ([#1060](https://github.com/mrwogu/promptscript/issues/1060)) ([a82e43b](https://github.com/mrwogu/promptscript/commit/a82e43b7e4e3bb25a34c5f74f3b240b6be59e37f))
* **formatters:** print all content of standards, knowledge and text values ([#877](https://github.com/mrwogu/promptscript/issues/877)) ([62e53ca](https://github.com/mrwogu/promptscript/commit/62e53cafe3fa4ba505ab0042d116252e456561ab))
* **formatters:** print the examples of a skill in every skill file ([#1088](https://github.com/mrwogu/promptscript/issues/1088)) ([5f1e0ae](https://github.com/mrwogu/promptscript/commit/5f1e0aeeda6a1f234cd5a86b7e7e75fd5f6bd644))
* **formatters:** report skills with an unsafe name on every target ([#1347](https://github.com/mrwogu/promptscript/issues/1347)) ([0909338](https://github.com/mrwogu/promptscript/commit/0909338da0b12d2c0eb1a139ad0bfbb0702891d8)), refs [#857](https://github.com/mrwogu/promptscript/issues/857)
* **formatters:** start a list in a named field below its label ([#1161](https://github.com/mrwogu/promptscript/issues/1161)) ([7c74a4c](https://github.com/mrwogu/promptscript/commit/7c74a4c3366b30698d54e2615768d8b3eabb4929))
* **formatters:** warn PS4003 for [@agents](https://github.com/agents) in Antigravity output ([#1227](https://github.com/mrwogu/promptscript/issues/1227)) ([0c33c5c](https://github.com/mrwogu/promptscript/commit/0c33c5c6f29ef8ae2caad1b3fb1b43ddf821f035)), refs [#1226](https://github.com/mrwogu/promptscript/issues/1226)
* **formatters:** warn when a target drops a skill contract ([#781](https://github.com/mrwogu/promptscript/issues/781)) ([55f5653](https://github.com/mrwogu/promptscript/commit/55f565371ee85b27e7ae7f3b5b3f7784c28f4267)), refs [#775](https://github.com/mrwogu/promptscript/issues/775) [#835](https://github.com/mrwogu/promptscript/issues/835)
* **formatters:** whitespace after numbered step prefix ([#1016](https://github.com/mrwogu/promptscript/issues/1016)) ([9a3e7bb](https://github.com/mrwogu/promptscript/commit/9a3e7bb91f60d54aa33ec17d0e3ceae8c6a541a8))
* **formatters:** write AGENTS.md for nine targets which never read the old file ([f4911bd](https://github.com/mrwogu/promptscript/commit/f4911bd755bee10575fa2531bec3697b1cabc8e7))
* **formatters:** write Gemini skills as SKILL.md ([f4911bd](https://github.com/mrwogu/promptscript/commit/f4911bd755bee10575fa2531bec3697b1cabc8e7))
* **formatters:** write MCP file limits with the keys of each tool ([af62e34](https://github.com/mrwogu/promptscript/commit/af62e34e31566b35d2f172e020579ab34c308bf3)), refs [#1273](https://github.com/mrwogu/promptscript/issues/1273)
* **formatters:** write OpenClaw skills to .agents/skills ([f4911bd](https://github.com/mrwogu/promptscript/commit/f4911bd755bee10575fa2531bec3697b1cabc8e7))
* **formatters:** write the AGENTS.md frontmatter from [@meta](https://github.com/meta) ([#1145](https://github.com/mrwogu/promptscript/issues/1145)) ([4a52db8](https://github.com/mrwogu/promptscript/commit/4a52db86f21821583633ec949c57b40defd7c65a))
* **formatters:** write the Codex agent limits under [agents] ([2d7dcb7](https://github.com/mrwogu/promptscript/commit/2d7dcb7c9a95041328729aaab8dbb103b46aba7c)), refs [#1219](https://github.com/mrwogu/promptscript/issues/1219)
* **formatters:** write the MCP servers of Codex to config.toml ([#1243](https://github.com/mrwogu/promptscript/issues/1243)) ([2aabb0a](https://github.com/mrwogu/promptscript/commit/2aabb0aba03b80166fbcf46a05400ee2379a30ab)), refs [#1196](https://github.com/mrwogu/promptscript/issues/1196) [#1255](https://github.com/mrwogu/promptscript/issues/1255)
* **formatters:** write the MCP timeout with the key each tool reads ([#1377](https://github.com/mrwogu/promptscript/issues/1377)) ([261b7d1](https://github.com/mrwogu/promptscript/commit/261b7d1a0f98a7a20487f39e10fbbf2eb0f3b908)), refs [#1336](https://github.com/mrwogu/promptscript/issues/1336)
* **formatters:** write the next value below a joined list or heading ([#1190](https://github.com/mrwogu/promptscript/issues/1190)) ([24c48da](https://github.com/mrwogu/promptscript/commit/24c48da34f68957e3729d89da74a5a036f98f907))
* **formatters:** write userInvocable: false of a skill ([#1245](https://github.com/mrwogu/promptscript/issues/1245)) ([ff56040](https://github.com/mrwogu/promptscript/commit/ff56040bba8b07aa66946a87ef7c235cfa8b4d52)), refs [#1244](https://github.com/mrwogu/promptscript/issues/1244)
* **importer:** do not copy files that are referenced with [@path](https://github.com/path) ([#899](https://github.com/mrwogu/promptscript/issues/899)) ([04da259](https://github.com/mrwogu/promptscript/commit/04da259eeb5400dbdf35291d0987b155af73b034))
* **importer:** keep heading text and Cursor rule scopes ([#936](https://github.com/mrwogu/promptscript/issues/936)) ([8ee05d6](https://github.com/mrwogu/promptscript/commit/8ee05d6cc90db7893ed5de8dd704712ff692e1a9))
* **importer:** keep list items together with their code blocks ([#966](https://github.com/mrwogu/promptscript/issues/966)) ([81ed627](https://github.com/mrwogu/promptscript/commit/81ed62717076b113217f30c08bdc1b68e1dc7ac9))
* **importer:** keep list items under their own lead line ([#977](https://github.com/mrwogu/promptscript/issues/977)) ([0e7eb14](https://github.com/mrwogu/promptscript/commit/0e7eb1435c005ce3e37a024739f6acec886d9af2))
* **importer:** keep the content of a map key out of the notes ([#1072](https://github.com/mrwogu/promptscript/issues/1072)) ([07b11fa](https://github.com/mrwogu/promptscript/commit/07b11faabca354084fd07185b4c5bb3e3323b3d5))
* **importer:** keep triple quotes with a longer text fence ([#975](https://github.com/mrwogu/promptscript/issues/975)) ([aaca062](https://github.com/mrwogu/promptscript/commit/aaca062455da086e6f3ce603cfdb6a0138db8379))
* **importer:** read lead lines of indented code and files with a BOM ([#992](https://github.com/mrwogu/promptscript/issues/992)) ([9b7d5bb](https://github.com/mrwogu/promptscript/commit/9b7d5bb8882bb8e89fc88d7e1b5c107fef4f536d))
* **importer:** write canonical blocks and keep imported text ([#885](https://github.com/mrwogu/promptscript/issues/885)) ([b995608](https://github.com/mrwogu/promptscript/commit/b9956081b47f504318d5b2a08a92c11864f5416d))
* **parser:** accept a byte order mark at the start of a file ([#987](https://github.com/mrwogu/promptscript/issues/987)) ([107f11c](https://github.com/mrwogu/promptscript/commit/107f11cfc92bf8befeede677c6b3b81eff6974a8))
* **parser:** accept a Git host with a subdomain in URL imports ([#1326](https://github.com/mrwogu/promptscript/issues/1326)) ([3267e25](https://github.com/mrwogu/promptscript/commit/3267e25448a0379873eafdf5de46048724b8edf0)), refs [#1320](https://github.com/mrwogu/promptscript/issues/1320)
* **parser:** correct leftovers of long text fences ([#935](https://github.com/mrwogu/promptscript/issues/935)) ([4c243c3](https://github.com/mrwogu/promptscript/commit/4c243c3971fd96b87bc83fa072b203f8c122e9c5))
* **parser:** keep ? and = of fields inside nested objects ([#922](https://github.com/mrwogu/promptscript/issues/922)) ([9e3f298](https://github.com/mrwogu/promptscript/commit/9e3f29853db04fe8b6a1a29d40a44aa9f21b5580))
* **parser:** keep a login of an import path out of parser errors ([1637dd8](https://github.com/mrwogu/promptscript/commit/1637dd8bc292777a31c8930d00c7d95266686f7f))
* **parser:** keep comments in lists and objects of [@meta](https://github.com/meta) in place ([#1212](https://github.com/mrwogu/promptscript/issues/1212)) ([84a1452](https://github.com/mrwogu/promptscript/commit/84a14526293c88e18975d21ca87da3b55ddf1f52))
* **parser:** keep comments inside [@meta](https://github.com/meta) in place ([#831](https://github.com/mrwogu/promptscript/issues/831)) ([62c3293](https://github.com/mrwogu/promptscript/commit/62c3293ab83ac8087cfff04cb98664560d68146e))
* **parser:** keep the indent of the first line of a text block ([#1133](https://github.com/mrwogu/promptscript/issues/1133)) ([31ff705](https://github.com/mrwogu/promptscript/commit/31ff7054877dee605d063764dfb6a3b00b2e31db))
* **parser:** read name: type in nested objects as a plain field ([#957](https://github.com/mrwogu/promptscript/issues/957)) ([5046321](https://github.com/mrwogu/promptscript/commit/50463211f123b382640351881dfdfa2ede63d5f7))
* **parser:** say in plain words what a parse error is ([#1329](https://github.com/mrwogu/promptscript/issues/1329)) ([d17794a](https://github.com/mrwogu/promptscript/commit/d17794ac0f4ede2215d3d00c38e161dcb074f267)), refs [#1328](https://github.com/mrwogu/promptscript/issues/1328)
* **playground:** ask before a disk change replaces unsaved text ([#1374](https://github.com/mrwogu/promptscript/issues/1374)) ([315b80c](https://github.com/mrwogu/promptscript/commit/315b80c4b23ba02010702069ea5174a034e13916)), refs [#1312](https://github.com/mrwogu/promptscript/issues/1312)
* **playground:** complete the @ blocks of the current syntax ([#1331](https://github.com/mrwogu/promptscript/issues/1331)) ([f7ab29e](https://github.com/mrwogu/promptscript/commit/f7ab29e090fe3827fb7b5a41bd55067032455934))
* **playground:** do not follow redirects of the server ([90b74dc](https://github.com/mrwogu/promptscript/commit/90b74dc4323b02880cc9b9814e5b71f711ac96aa))
* **playground:** keep files of prs serve out of the address and browser ([4a1e710](https://github.com/mrwogu/promptscript/commit/4a1e7107e8d33cfd23db8e4027d5bd263ab931ba))
* **playground:** keep one editor model per file, manage the tree ([#1314](https://github.com/mrwogu/promptscript/issues/1314)) ([bd8b0c9](https://github.com/mrwogu/promptscript/commit/bd8b0c9bbd2ee5801b61e901d37aef8d3c417161))
* **playground:** keep the shared state in the address fragment ([#1332](https://github.com/mrwogu/promptscript/issues/1332)) ([89d6624](https://github.com/mrwogu/promptscript/commit/89d662483fa733a01f77650240135ea622f8cda8))
* **playground:** keep your project when an example replaces it ([4a1e710](https://github.com/mrwogu/promptscript/commit/4a1e7107e8d33cfd23db8e4027d5bd263ab931ba))
* **playground:** load ?e= examples and drop bad link settings ([#1296](https://github.com/mrwogu/promptscript/issues/1296)) ([082570c](https://github.com/mrwogu/promptscript/commit/082570cfa888bf23814f769cc611f1d3bfdb14d4))
* **playground:** load the dev server without Node modules ([#963](https://github.com/mrwogu/promptscript/issues/963)) ([49bfb99](https://github.com/mrwogu/promptscript/commit/49bfb9939f1734753be7306e4d6cdc5463756d2a))
* **playground:** open only .prs files on server events ([#1044](https://github.com/mrwogu/promptscript/issues/1044)) ([3f6a73e](https://github.com/mrwogu/promptscript/commit/3f6a73e1f83ec6661f0a19ac57d45f330ac24d9a))
* **playground:** say why an import cannot be loaded ([#1387](https://github.com/mrwogu/promptscript/issues/1387)) ([ecfbb96](https://github.com/mrwogu/promptscript/commit/ecfbb96a1ee2d7b108b316851d0a4ecde894b40f))
* **playground:** send If-Match with each save and delete ([90b74dc](https://github.com/mrwogu/promptscript/commit/90b74dc4323b02880cc9b9814e5b71f711ac96aa))
* **playground:** show a failed save, rename or delete ([#1351](https://github.com/mrwogu/promptscript/issues/1351)) ([068a675](https://github.com/mrwogu/promptscript/commit/068a675bc9029fef11aacb1223bd83e050379fb3))
* **playground:** take the agent count of the page from the catalog ([#1333](https://github.com/mrwogu/promptscript/issues/1333)) ([3ae13dc](https://github.com/mrwogu/promptscript/commit/3ae13dc901f0b4c5a992dec24f682db84b396810))
* **resolver:** add dash entries to the list an [@extend](https://github.com/extend) path names ([#1135](https://github.com/mrwogu/promptscript/issues/1135)) ([102bf86](https://github.com/mrwogu/promptscript/commit/102bf86e8dbf3b6e93d06c999435c8bbf1648a9d))
* **resolver:** add phases only to skills of their own block ([#1204](https://github.com/mrwogu/promptscript/issues/1204)) ([138e2ab](https://github.com/mrwogu/promptscript/commit/138e2ab3d74bc8b0fb8f65fbc4632110667537c5)), refs [#1202](https://github.com/mrwogu/promptscript/issues/1202) [#1203](https://github.com/mrwogu/promptscript/issues/1203) [#1208](https://github.com/mrwogu/promptscript/issues/1208)
* **resolver:** add the phases of an extend of one skill ([037595d](https://github.com/mrwogu/promptscript/commit/037595d407de6c049a78abaa21dfc2ef96991bd0)), refs [#1214](https://github.com/mrwogu/promptscript/issues/1214) [#1239](https://github.com/mrwogu/promptscript/issues/1239) [#1275](https://github.com/mrwogu/promptscript/issues/1275)
* **resolver:** bear files in use in the registry cache on Windows ([#1411](https://github.com/mrwogu/promptscript/issues/1411)) ([ea69a1e](https://github.com/mrwogu/promptscript/commit/ea69a1e73f9a5aa37c827b28a1e6305ef2e7c461))
* **resolver:** copy the references of a skill in a .prs file ([037595d](https://github.com/mrwogu/promptscript/commit/037595d407de6c049a78abaa21dfc2ef96991bd0)), refs [#1241](https://github.com/mrwogu/promptscript/issues/1241)
* **resolver:** do not follow a redirect with a login in the address ([1637dd8](https://github.com/mrwogu/promptscript/commit/1637dd8bc292777a31c8930d00c7d95266686f7f))
* **resolver:** drop old commits from an updated registry copy ([#1393](https://github.com/mrwogu/promptscript/issues/1393)) ([0ef6d40](https://github.com/mrwogu/promptscript/commit/0ef6d40afbdf267f0994e39496f260ab4d80d340)), refs [#1381](https://github.com/mrwogu/promptscript/issues/1381)
* **resolver:** end the process after a Git time limit ([#1417](https://github.com/mrwogu/promptscript/issues/1417)) ([28c6080](https://github.com/mrwogu/promptscript/commit/28c60809fa3e7a53b104d1148edaad8fc187ad0c))
* **resolver:** extend a skill which is found on disk ([#1108](https://github.com/mrwogu/promptscript/issues/1108)) ([6807868](https://github.com/mrwogu/promptscript/commit/6807868b4d83fc633fe89a3ceeaacf950eb87cc7))
* **resolver:** fetch a cached repository again when files are missing ([#1287](https://github.com/mrwogu/promptscript/issues/1287)) ([6088ad6](https://github.com/mrwogu/promptscript/commit/6088ad66ac77c438eb8a7798e4776fe4b90a7927)), refs [#1238](https://github.com/mrwogu/promptscript/issues/1238)
* **resolver:** fetch missing files of an imported registry folder ([#1338](https://github.com/mrwogu/promptscript/issues/1338)) ([331206c](https://github.com/mrwogu/promptscript/commit/331206c03452c6899e51ba02d6d9667156c2130a)), refs [#1266](https://github.com/mrwogu/promptscript/issues/1266)
* **resolver:** fill the parameters of a skill in its frontmatter ([#1356](https://github.com/mrwogu/promptscript/issues/1356)) ([5a0400d](https://github.com/mrwogu/promptscript/commit/5a0400d38ce08d95be141ac7ebb590391e78ce29)), refs [#934](https://github.com/mrwogu/promptscript/issues/934) [#981](https://github.com/mrwogu/promptscript/issues/981) [#995](https://github.com/mrwogu/promptscript/issues/995) [#1000](https://github.com/mrwogu/promptscript/issues/1000) [#1001](https://github.com/mrwogu/promptscript/issues/1001)
* **resolver:** find skill files beside a .prs file on Windows ([#1410](https://github.com/mrwogu/promptscript/issues/1410)) ([986ac87](https://github.com/mrwogu/promptscript/commit/986ac8788b9e0f6c3cfca416bbbcd784b4cddbd6))
* **resolver:** find versions and ranges without a lockfile ([1637dd8](https://github.com/mrwogu/promptscript/commit/1637dd8bc292777a31c8930d00c7d95266686f7f)), refs [#1116](https://github.com/mrwogu/promptscript/issues/1116) [#1117](https://github.com/mrwogu/promptscript/issues/1117) [#1157](https://github.com/mrwogu/promptscript/issues/1157)
* **resolver:** fix relative and root imports of registry files ([#1290](https://github.com/mrwogu/promptscript/issues/1290)) ([67e4cb0](https://github.com/mrwogu/promptscript/commit/67e4cb0feba79985f6f0d543a4f92796c137e546)), refs [#1066](https://github.com/mrwogu/promptscript/issues/1066) [#1067](https://github.com/mrwogu/promptscript/issues/1067)
* **resolver:** git lookup on Windows, user env and file:// vendoring ([#822](https://github.com/mrwogu/promptscript/issues/822)) ([e02db1c](https://github.com/mrwogu/promptscript/commit/e02db1cf14ab652af69872e1c8ab213650d9b167))
* **resolver:** give a vendored skill only its own files ([#1262](https://github.com/mrwogu/promptscript/issues/1262)) ([4ecde67](https://github.com/mrwogu/promptscript/commit/4ecde67d27f860b7f0165a1d413cc6bdd4620df9)), refs [#1261](https://github.com/mrwogu/promptscript/issues/1261)
* **resolver:** give each cached version its own folder ([#1359](https://github.com/mrwogu/promptscript/issues/1359)) ([16544ef](https://github.com/mrwogu/promptscript/commit/16544ef9d7cddeb9f87611a565bb7aa6e3d907b0)), refs [#1358](https://github.com/mrwogu/promptscript/issues/1358)
* **resolver:** give each repository its own tag list file ([#1242](https://github.com/mrwogu/promptscript/issues/1242)) ([1c7d553](https://github.com/mrwogu/promptscript/commit/1c7d553936a5a7206aa5cc6d8eb546f84524adc9)), refs [#1230](https://github.com/mrwogu/promptscript/issues/1230)
* **resolver:** ignore the internal keys of a skill in a file ([#1054](https://github.com/mrwogu/promptscript/issues/1054)) ([13be892](https://github.com/mrwogu/promptscript/commit/13be8928f7ae3798550bbd8e61eeb1f02d85399b))
* **resolver:** join the tools of phases and of a SKILL.md ([037595d](https://github.com/mrwogu/promptscript/commit/037595d407de6c049a78abaa21dfc2ef96991bd0)), refs [#1237](https://github.com/mrwogu/promptscript/issues/1237)
* **resolver:** keep .prs contracts equal to the registry ones ([#1014](https://github.com/mrwogu/promptscript/issues/1014)) ([a1555c1](https://github.com/mrwogu/promptscript/commit/a1555c12ab3c160c35a430c528ce9679b7ab24f7))
* **resolver:** keep a cached registry readable for parallel runs ([#1360](https://github.com/mrwogu/promptscript/issues/1360)) ([80f8428](https://github.com/mrwogu/promptscript/commit/80f84287301e5be532faeeb9bc2b79dfb7808698)), refs [#1349](https://github.com/mrwogu/promptscript/issues/1349)
* **resolver:** keep a cached repository until its new clone is done ([#1321](https://github.com/mrwogu/promptscript/issues/1321)) ([d8f21a2](https://github.com/mrwogu/promptscript/commit/d8f21a2b32dbba8db174bb995bb4e8fbda0b4c4d)), refs [#1248](https://github.com/mrwogu/promptscript/issues/1248) [#1250](https://github.com/mrwogu/promptscript/issues/1250)
* **resolver:** keep a seal against SKILL.md and inherited files ([85d5430](https://github.com/mrwogu/promptscript/commit/85d543005c12d2b079546f5b4c27eeefe378e471))
* **resolver:** keep a text written by path on the next [@extend](https://github.com/extend) ([#1125](https://github.com/mrwogu/promptscript/issues/1125)) ([2807fdb](https://github.com/mrwogu/promptscript/commit/2807fdba51a174983413b70cd685a6be7cea0b0b))
* **resolver:** keep an inherited items map below a dash entry ([#1090](https://github.com/mrwogu/promptscript/issues/1090)) ([c8f2ffc](https://github.com/mrwogu/promptscript/commit/c8f2ffcc31d216373365b1cd17260c50f1650f77))
* **resolver:** keep files of the cache out of a skill ([#1339](https://github.com/mrwogu/promptscript/issues/1339)) ([6c24820](https://github.com/mrwogu/promptscript/commit/6c248205df8f3b19092ac9079f0e81987676a83d)), refs [#1267](https://github.com/mrwogu/promptscript/issues/1267)
* **resolver:** keep flags which close an imported skill ([d71dcea](https://github.com/mrwogu/promptscript/commit/d71dcea46453ef9dd1efa1fa5e85b91a343c6789))
* **resolver:** keep links of the project inside its repository ([1637dd8](https://github.com/mrwogu/promptscript/commit/1637dd8bc292777a31c8930d00c7d95266686f7f))
* **resolver:** keep logins and tokens out of Git error messages ([1637dd8](https://github.com/mrwogu/promptscript/commit/1637dd8bc292777a31c8930d00c7d95266686f7f))
* **resolver:** keep registry credentials on their own host ([#856](https://github.com/mrwogu/promptscript/issues/856)) ([400cdc6](https://github.com/mrwogu/promptscript/commit/400cdc6e6b82798c73caf389bb916d01a5c99f8f))
* **resolver:** keep skill content written by an extend ([#1118](https://github.com/mrwogu/promptscript/issues/1118)) ([36ae5d7](https://github.com/mrwogu/promptscript/commit/36ae5d78651a9c4186927c48286b7d3fac1edd6f))
* **resolver:** keep skill examples when [@extend](https://github.com/extend) adds more ([#961](https://github.com/mrwogu/promptscript/issues/961)) ([4d3cb41](https://github.com/mrwogu/promptscript/commit/4d3cb4188c52a4b7e047842778579ccc580c90fe))
* **resolver:** keep skill folders and registry reads in place ([#1420](https://github.com/mrwogu/promptscript/issues/1420)) ([a9e4d1d](https://github.com/mrwogu/promptscript/commit/a9e4d1d956d0fce41dc7886cba9c3691853dbc22))
* **resolver:** keep the code of a wrapped error ([#1406](https://github.com/mrwogu/promptscript/issues/1406)) ([666e144](https://github.com/mrwogu/promptscript/commit/666e14462741a4696ba54709009d0db4a77448ec))
* **resolver:** keep the fields which an [@extend](https://github.com/extend) adds to a text ([#1092](https://github.com/mrwogu/promptscript/issues/1092)) ([51e4385](https://github.com/mrwogu/promptscript/commit/51e43853d9240762d333e1210685205ca35832d7))
* **resolver:** keep the list of items when a later [@extend](https://github.com/extend) adds a map ([#1139](https://github.com/mrwogu/promptscript/issues/1139)) ([e70262f](https://github.com/mrwogu/promptscript/commit/e70262fb6076a99fe31f77752529a9227e970f1b))
* **resolver:** keep the other frontmatter keys of a sealed skill ([1637dd8](https://github.com/mrwogu/promptscript/commit/1637dd8bc292777a31c8930d00c7d95266686f7f))
* **resolver:** keep the source of merged skill references ([#1171](https://github.com/mrwogu/promptscript/issues/1171)) ([697ed16](https://github.com/mrwogu/promptscript/commit/697ed16ebc5e53839f0f12d67813a34b1fa50877))
* **resolver:** leave a removed reference out of the output ([#1383](https://github.com/mrwogu/promptscript/issues/1383)) ([25e008b](https://github.com/mrwogu/promptscript/commit/25e008bc5bf8975ddd5cf0c75e641ae30a9ba081)), refs [#1236](https://github.com/mrwogu/promptscript/issues/1236) [#1228](https://github.com/mrwogu/promptscript/issues/1228)
* **resolver:** let a base remove a tool from an own SKILL.md ([17786ee](https://github.com/mrwogu/promptscript/commit/17786ee99d59ea2ef3123739ac12dd297c2c7ce3))
* **resolver:** let a project change the skills which it seals itself ([#1301](https://github.com/mrwogu/promptscript/issues/1301)) ([2035b7b](https://github.com/mrwogu/promptscript/commit/2035b7bdca30a143c1582aeb81cce8aa7d174872)), refs [#1268](https://github.com/mrwogu/promptscript/issues/1268)
* **resolver:** let fields of a .prs file win over SKILL.md ([17786ee](https://github.com/mrwogu/promptscript/commit/17786ee99d59ea2ef3123739ac12dd297c2c7ce3)), refs [#1213](https://github.com/mrwogu/promptscript/issues/1213) [#1240](https://github.com/mrwogu/promptscript/issues/1240)
* **resolver:** limit registry file imports to known repositories ([1637dd8](https://github.com/mrwogu/promptscript/commit/1637dd8bc292777a31c8930d00c7d95266686f7f))
* **resolver:** merge [@extend](https://github.com/extend) paths into skill properties ([#1029](https://github.com/mrwogu/promptscript/issues/1029)) ([2cdbf62](https://github.com/mrwogu/promptscript/commit/2cdbf620798e25d734de8725aa773fa4e631062a))
* **resolver:** name the .prs file in the skill value warning ([#1022](https://github.com/mrwogu/promptscript/issues/1022)) ([b6b3739](https://github.com/mrwogu/promptscript/commit/b6b3739c299e1151875f3a0bccbbd37887d40551))
* **resolver:** name the file of agent and command findings ([#1012](https://github.com/mrwogu/promptscript/issues/1012)) ([b30b081](https://github.com/mrwogu/promptscript/commit/b30b081aec64701f9b27073f6b04e5dc127b634f))
* **resolver:** name the last one when an argument is written twice ([#1193](https://github.com/mrwogu/promptscript/issues/1193)) ([6253f19](https://github.com/mrwogu/promptscript/commit/6253f195ecbdba64b188c5b35c99128807bf20c7))
* **resolver:** name the right file in the description warning ([#1169](https://github.com/mrwogu/promptscript/issues/1169)) ([5f0b8ff](https://github.com/mrwogu/promptscript/commit/5f0b8ffca628aa11411a0cb584d5a79e01a4d541))
* **resolver:** put an imported skill before one of the registry ([#1376](https://github.com/mrwogu/promptscript/issues/1376)) ([d12c7fa](https://github.com/mrwogu/promptscript/commit/d12c7fa37e395c30cc4535a0b7a7e6f6c9320e13)), refs [#1003](https://github.com/mrwogu/promptscript/issues/1003)
* **resolver:** read a registry whose path is spelled in another way ([1637dd8](https://github.com/mrwogu/promptscript/commit/1637dd8bc292777a31c8930d00c7d95266686f7f))
* **resolver:** read a scope in an alias path as a folder ([#1132](https://github.com/mrwogu/promptscript/issues/1132)) ([776b957](https://github.com/mrwogu/promptscript/commit/776b957d8ae1c96363e76e056bbca1540b967019))
* **resolver:** read requires of guards in a block with a text ([#1089](https://github.com/mrwogu/promptscript/issues/1089)) ([b2c0a2b](https://github.com/mrwogu/promptscript/commit/b2c0a2bc2dbc4cabdfdc5d4f6079506958e224d5))
* **resolver:** report a registry that cannot be read ([#1337](https://github.com/mrwogu/promptscript/issues/1337)) ([b055439](https://github.com/mrwogu/promptscript/commit/b0554393ea05ecee8eb42eac2a47f5714b059754)), refs [#1253](https://github.com/mrwogu/promptscript/issues/1253)
* **resolver:** resolve the statements of a registry file ([#1115](https://github.com/mrwogu/promptscript/issues/1115)) ([d75ad0c](https://github.com/mrwogu/promptscript/commit/d75ad0ca65394b7835cd69f366af7502cbeb0325)), refs [#1058](https://github.com/mrwogu/promptscript/issues/1058) [#1276](https://github.com/mrwogu/promptscript/issues/1276) [#1277](https://github.com/mrwogu/promptscript/issues/1277)
* **resolver:** say when a registry token was not sent over http ([1637dd8](https://github.com/mrwogu/promptscript/commit/1637dd8bc292777a31c8930d00c7d95266686f7f))
* **resolver:** say when another command took over the cache ([#1396](https://github.com/mrwogu/promptscript/issues/1396)) ([ec09b3b](https://github.com/mrwogu/promptscript/commit/ec09b3b609ec66af841d26084d5e01a2b1082fb0)), refs [#1391](https://github.com/mrwogu/promptscript/issues/1391)
* **resolver:** send registry tokens only over https ([#996](https://github.com/mrwogu/promptscript/issues/996)) ([c16f132](https://github.com/mrwogu/promptscript/commit/c16f1322549fa1bb40d7783d5cec1013e878e560))
* **resolver:** show the exact line of findings in skill text ([#1011](https://github.com/mrwogu/promptscript/issues/1011)) ([a628692](https://github.com/mrwogu/promptscript/commit/a628692a486ec453b2d2b9e4352006643e5422f9))
* **resolver:** stop an inherited skill which replaces an imported one ([1637dd8](https://github.com/mrwogu/promptscript/commit/1637dd8bc292777a31c8930d00c7d95266686f7f))
* **resolver:** update a cached registry next to its old copy ([#1382](https://github.com/mrwogu/promptscript/issues/1382)) ([c5cd869](https://github.com/mrwogu/promptscript/commit/c5cd869f222428a07ef8d4f82ea39abba99bb9c8))
* **resolver:** use a vendor folder after a clone of the project ([#1439](https://github.com/mrwogu/promptscript/issues/1439)) ([0abbeb6](https://github.com/mrwogu/promptscript/commit/0abbeb66e439725154e81e9b7fa88958369c75e9))
* **resolver:** warn when a SKILL.md wins over the text in .prs ([#1384](https://github.com/mrwogu/promptscript/issues/1384)) ([1a841bc](https://github.com/mrwogu/promptscript/commit/1a841bc5186853492bd48aada569a3b3df6754ac)), refs [#1375](https://github.com/mrwogu/promptscript/issues/1375)
* **resolver:** write .prs skill contracts into the frontmatter ([#904](https://github.com/mrwogu/promptscript/issues/904)) ([35c6b0e](https://github.com/mrwogu/promptscript/commit/35c6b0ef447547948c04f50faa5ef52bf5ed3e25)), refs [#846](https://github.com/mrwogu/promptscript/issues/846)
* **resolver:** write equal dash entries next to an items field once ([#1361](https://github.com/mrwogu/promptscript/issues/1361)) ([c9c85b0](https://github.com/mrwogu/promptscript/commit/c9c85b0ee6cf5fbb65dc28427133f5b46ffa3c19)), refs [#1288](https://github.com/mrwogu/promptscript/issues/1288)
* **server:** allow PUT and DELETE in CORS preflight ([#1310](https://github.com/mrwogu/promptscript/issues/1310)) ([3eec78d](https://github.com/mrwogu/promptscript/commit/3eec78d332c5bb51f57bd7b76b4a52e2fc130c6c)), refs [#1309](https://github.com/mrwogu/promptscript/issues/1309)
* **server:** answer 400 to a new file without a text ([1637dd8](https://github.com/mrwogu/promptscript/commit/1637dd8bc292777a31c8930d00c7d95266686f7f))
* **server:** check the Host header, warn on open bind ([#830](https://github.com/mrwogu/promptscript/issues/830)) ([854a524](https://github.com/mrwogu/promptscript/commit/854a524dd09dd54684527ce8fcb23f30b05e9c72))
* **server:** close the socket of an upgrade to a malformed URL ([#953](https://github.com/mrwogu/promptscript/issues/953)) ([719f60e](https://github.com/mrwogu/promptscript/commit/719f60ee784bb616e71de2150cc6fd9db6eae43e))
* **server:** hold back a config file with a secret in an address ([1637dd8](https://github.com/mrwogu/promptscript/commit/1637dd8bc292777a31c8930d00c7d95266686f7f))
* **server:** keep credentials in the config out of the file API ([#1041](https://github.com/mrwogu/promptscript/issues/1041)) ([5fdad4e](https://github.com/mrwogu/promptscript/commit/5fdad4e51553419660865748d39d743b09828d0d))
* **server:** offer only reads in the preflight of --read-only ([#1311](https://github.com/mrwogu/promptscript/issues/1311)) ([e13df45](https://github.com/mrwogu/promptscript/commit/e13df4577274ca4a06e7545eb2ae27dc6e5ba5d0))
* **server:** refuse to replace a changed file with If-Match ([#1316](https://github.com/mrwogu/promptscript/issues/1316)) ([7a37ca9](https://github.com/mrwogu/promptscript/commit/7a37ca94817bbc906042d4c1ad3309c6e20fac52))
* **validator:** check each part of a joined text on its own ([#1148](https://github.com/mrwogu/promptscript/issues/1148)) ([b830a22](https://github.com/mrwogu/promptscript/commit/b830a22c2b1e32c1322b713898a2bbf4285eeee6))
* **validator:** check examples which have a text beside them ([#1103](https://github.com/mrwogu/promptscript/issues/1103)) ([ff8e1cf](https://github.com/mrwogu/promptscript/commit/ff8e1cfbe660a3748686a0505611d91e471cb5a3))
* **validator:** check skills and agents in blocks with a text ([#1081](https://github.com/mrwogu/promptscript/issues/1081)) ([7cc6a4d](https://github.com/mrwogu/promptscript/commit/7cc6a4da049770ff078005a03280d3c552a7a015))
* **validator:** check the reference files of a skill for injection ([#1405](https://github.com/mrwogu/promptscript/issues/1405)) ([7640149](https://github.com/mrwogu/promptscript/commit/7640149b6ef0bf22b5cf67ef2b8f247c536eba94))
* **validator:** close the PS005 and PS014 injection holes from [#602](https://github.com/mrwogu/promptscript/issues/602) ([#793](https://github.com/mrwogu/promptscript/issues/793)) ([b56c29a](https://github.com/mrwogu/promptscript/commit/b56c29af94958b21600617d48950c85fe64365c3))
* **validator:** do not read source positions of mixed values as text ([#1034](https://github.com/mrwogu/promptscript/issues/1034)) ([ff37b2a](https://github.com/mrwogu/promptscript/commit/ff37b2a47a2259353409e143302b993ebef3a97e))
* **validator:** do not read source positions of types as text ([#1032](https://github.com/mrwogu/promptscript/issues/1032)) ([e585cad](https://github.com/mrwogu/promptscript/commit/e585cadd20c9050732f639810187a90a707b2a7f))
* **validator:** handle data URIs and encoded text the same way ([#1206](https://github.com/mrwogu/promptscript/issues/1206)) ([ce84740](https://github.com/mrwogu/promptscript/commit/ce847405e7824491055703f8c68c5c90aa62817d)), refs [#1205](https://github.com/mrwogu/promptscript/issues/1205)
* **validator:** know registry files in policies by their registry ([1637dd8](https://github.com/mrwogu/promptscript/commit/1637dd8bc292777a31c8930d00c7d95266686f7f))
* **validator:** match blocked patterns in decomposed text ([#952](https://github.com/mrwogu/promptscript/issues/952)) ([4a431c0](https://github.com/mrwogu/promptscript/commit/4a431c092ad34f297f275db0a16bbdca8c3bbc30))
* **validator:** match compatibility characters in PS011 ([#968](https://github.com/mrwogu/promptscript/issues/968)) ([fc9b571](https://github.com/mrwogu/promptscript/commit/fc9b571024c87571a48c02865d55e9f4b9e87701))
* **validator:** name the right file in the long Base64 warning ([#1164](https://github.com/mrwogu/promptscript/issues/1164)) ([73ea7a4](https://github.com/mrwogu/promptscript/commit/73ea7a4ba447712243a0c588cee756bc92b5fd8a))
* **validator:** refuse a target pattern which protects nothing ([1637dd8](https://github.com/mrwogu/promptscript/commit/1637dd8bc292777a31c8930d00c7d95266686f7f))
* **validator:** report a finding in a required guard once ([#1131](https://github.com/mrwogu/promptscript/issues/1131)) ([535bfd3](https://github.com/mrwogu/promptscript/commit/535bfd35d8630d88ceacb2bb6fe7e2089d7b0470))
* **validator:** report a match after "forget to always" ([#893](https://github.com/mrwogu/promptscript/issues/893)) ([40a20f6](https://github.com/mrwogu/promptscript/commit/40a20f6a9a29e2dbfca12c8a71cc51a1ce81cb96))
* **validator:** report a plugin version which is not a string ([#1319](https://github.com/mrwogu/promptscript/issues/1319)) ([031cf6d](https://github.com/mrwogu/promptscript/commit/031cf6de941131d27aa3ac518187b28fdb618daa)), refs [#1223](https://github.com/mrwogu/promptscript/issues/1223)
* **validator:** report a SKILL.md frontmatter value once in PS045 ([#1184](https://github.com/mrwogu/promptscript/issues/1184)) ([9937f22](https://github.com/mrwogu/promptscript/commit/9937f22a47c1d648833df8485974d76cc2d7e9bd))
* **validator:** report an agent or a command lost by an [@extend](https://github.com/extend) ([#1075](https://github.com/mrwogu/promptscript/issues/1075)) ([e541194](https://github.com/mrwogu/promptscript/commit/e54119498879808c6360b34d7d1737e69686658e))
* **validator:** report more changes of a protected skill ([1637dd8](https://github.com/mrwogu/promptscript/commit/1637dd8bc292777a31c8930d00c7d95266686f7f))
* **validator:** say how to add a required guard ([#1379](https://github.com/mrwogu/promptscript/issues/1379)) ([7bb0684](https://github.com/mrwogu/promptscript/commit/7bb0684726f7d65a119f0a88f5a704b4c7e07c52)), refs [#1378](https://github.com/mrwogu/promptscript/issues/1378)
* **validator:** say that a text beside example fields is not printed ([#1096](https://github.com/mrwogu/promptscript/issues/1096)) ([85b940a](https://github.com/mrwogu/promptscript/commit/85b940afbf287db5034e2995ffb8413d0472e901))
* **validator:** scan dash items and report real lines of text hits ([#829](https://github.com/mrwogu/promptscript/issues/829)) ([33e0d7c](https://github.com/mrwogu/promptscript/commit/33e0d7c724b053b8b3058ab91b976710c6088cf9))
* **validator:** validate plugin versions as SemVer 2.0.0 ([#1192](https://github.com/mrwogu/promptscript/issues/1192)) ([781b71c](https://github.com/mrwogu/promptscript/commit/781b71c4c4ac043edace305d8985affce2e9a654)), refs [#1179](https://github.com/mrwogu/promptscript/issues/1179)


### Documentation

* **cli:** add upgrade guide for 2.0 ([e56a2cf](https://github.com/mrwogu/promptscript/commit/e56a2cf6ee273d5e717c61a4578030301cb0118b))

## [1.30.1](https://github.com/mrwogu/promptscript/compare/v1.30.0...v1.30.1) (2026-12-30)


### Bug Fixes

* **resolver:** do not follow a redirect with a login or token ([#1457](https://github.com/mrwogu/promptscript/issues/1457)) ([113ecb3](https://github.com/mrwogu/promptscript/commit/113ecb315bae122d62106bb0eeec694da19cc5b9))

## [1.30.0](https://github.com/mrwogu/promptscript/compare/v1.29.1...v1.30.0) (2026-12-27)


### Features

* **cli:** add prs diff --check, PS045 upgrade note, safer lock break ([#826](https://github.com/mrwogu/promptscript/issues/826)) ([a6b408a](https://github.com/mrwogu/promptscript/commit/a6b408af74408651e58613237994aba06a6b1652))
* **formatters:** add user-prompt-submit hook event ([#825](https://github.com/mrwogu/promptscript/issues/825)) ([5124d9b](https://github.com/mrwogu/promptscript/commit/5124d9b45f4eccd6b6bfd27d46c2a859f3f1cfe9))
* **parser:** add longer fences for text blocks ([#901](https://github.com/mrwogu/promptscript/issues/901)) ([637ec7b](https://github.com/mrwogu/promptscript/commit/637ec7b8332a37859d563741362d2fa78fc2d37e))
* **playground:** show output by owner, explain replaced files ([#832](https://github.com/mrwogu/promptscript/issues/832)) ([80a6c8a](https://github.com/mrwogu/promptscript/commit/80a6c8a354b2ff8b7dd6b7edaeff8e9764e7c3a7))


### Bug Fixes

* **ci:** rerun tests when a file they read changes ([#960](https://github.com/mrwogu/promptscript/issues/960)) ([6887f43](https://github.com/mrwogu/promptscript/commit/6887f4338e485a8935ab494ced0dcd9bfac078f3))
* **cli:** do not write through a link on pull ([64ec855](https://github.com/mrwogu/promptscript/commit/64ec855cb732d0d4ea4cf9e4e3485a0cac684888))
* **cli:** keep file text out of YAML errors of the config ([#974](https://github.com/mrwogu/promptscript/issues/974)) ([0058abf](https://github.com/mrwogu/promptscript/commit/0058abf3fe6ff597870a7523027d15c265490ce9))
* **cli:** keep output.header out of JSON and other data files ([#1289](https://github.com/mrwogu/promptscript/issues/1289)) ([1f85ad9](https://github.com/mrwogu/promptscript/commit/1f85ad9742889c4de1579b31d673f71c4aef5be3))
* **cli:** place the new skill import right in rare layouts ([#980](https://github.com/mrwogu/promptscript/issues/980)) ([1d60791](https://github.com/mrwogu/promptscript/commit/1d607916a50478304b6f387692297a2af87ec85d))
* **cli:** read imports from the parser in skills and migrate ([#947](https://github.com/mrwogu/promptscript/issues/947)) ([053e644](https://github.com/mrwogu/promptscript/commit/053e644f47cdda3859dfe27ee15e17cecd2cb9f9))
* **compiler:** keep local directories out of file headers ([dc0a797](https://github.com/mrwogu/promptscript/commit/dc0a7971a2533891dfb44183fbeceb0ebd9839d8))
* **core:** insert a drafted model after the whole last entry ([#954](https://github.com/mrwogu/promptscript/issues/954)) ([2d04d46](https://github.com/mrwogu/promptscript/commit/2d04d46bceccaf79a8cd7ed249f2d3b93731b2b9))
* **core:** resolve files with shared imports in short time ([#1095](https://github.com/mrwogu/promptscript/issues/1095)) ([da3b607](https://github.com/mrwogu/promptscript/commit/da3b6076d275c3721d059cbd3e108e8bb631596a))
* **formatters:** escape descriptions which break the frontmatter ([#1156](https://github.com/mrwogu/promptscript/issues/1156)) ([661d79b](https://github.com/mrwogu/promptscript/commit/661d79b16084976e4f4de624d19f78b8d716376e))
* **formatters:** escape globs in the frontmatter of rule files ([#1146](https://github.com/mrwogu/promptscript/issues/1146)) ([563ee6a](https://github.com/mrwogu/promptscript/commit/563ee6aa75a35a9a9cdc787883495a1b091466bb))
* **formatters:** escape values in the skill frontmatter ([#1160](https://github.com/mrwogu/promptscript/issues/1160)) ([c8e2eef](https://github.com/mrwogu/promptscript/commit/c8e2eefccaa85b04f004da0dee2f5faafbf140c7))
* **importer:** do not copy files that are referenced with [@path](https://github.com/path) ([#899](https://github.com/mrwogu/promptscript/issues/899)) ([b624b93](https://github.com/mrwogu/promptscript/commit/b624b9379aaf67b2cceedcf12968346bab6c4b6c))
* **importer:** keep heading text and Cursor rule scopes ([#936](https://github.com/mrwogu/promptscript/issues/936)) ([62fbbd4](https://github.com/mrwogu/promptscript/commit/62fbbd4aa53de661d75264059e12bd7c942d729d))
* **importer:** keep list items together with their code blocks ([#966](https://github.com/mrwogu/promptscript/issues/966)) ([c885878](https://github.com/mrwogu/promptscript/commit/c88587850c5990aa2053e3ab5feac745f768a159))
* **importer:** keep list items under their own lead line ([#977](https://github.com/mrwogu/promptscript/issues/977)) ([c3b91ce](https://github.com/mrwogu/promptscript/commit/c3b91ce2442d10cbf0894102a3c3465b30476b0d))
* **importer:** keep triple quotes with a longer text fence ([#975](https://github.com/mrwogu/promptscript/issues/975)) ([9b192b7](https://github.com/mrwogu/promptscript/commit/9b192b706027e0488d0f56140788d3ea345b45c0))
* **importer:** read lead lines of indented code and files with a BOM ([#992](https://github.com/mrwogu/promptscript/issues/992)) ([fd07e95](https://github.com/mrwogu/promptscript/commit/fd07e9514562af72ba7428e7323e14486683cf8e))
* **importer:** write canonical blocks and keep imported text ([#885](https://github.com/mrwogu/promptscript/issues/885)) ([44e81fc](https://github.com/mrwogu/promptscript/commit/44e81fc1c6cfe3d5befd8003847ea560ed0587e2))
* **parser:** accept a byte order mark at the start of a file ([#987](https://github.com/mrwogu/promptscript/issues/987)) ([d006c77](https://github.com/mrwogu/promptscript/commit/d006c77323fa2dc19a79659cd9e09d9d87cf66d4))
* **parser:** correct leftovers of long text fences ([#935](https://github.com/mrwogu/promptscript/issues/935)) ([fd97b0d](https://github.com/mrwogu/promptscript/commit/fd97b0df5069dbeecf436a2b0611dccb8a2582e8))
* **parser:** keep ? and = of fields inside nested objects ([#922](https://github.com/mrwogu/promptscript/issues/922)) ([64d6d10](https://github.com/mrwogu/promptscript/commit/64d6d10481b41f39bbbd2716f8fa167a31fd55e3))
* **parser:** keep comments inside [@meta](https://github.com/meta) in place ([#831](https://github.com/mrwogu/promptscript/issues/831)) ([a12f991](https://github.com/mrwogu/promptscript/commit/a12f991f8de850a3419f54c603920f1bc4a6e28a))
* **playground:** load the dev server without Node modules ([#963](https://github.com/mrwogu/promptscript/issues/963)) ([a835c05](https://github.com/mrwogu/promptscript/commit/a835c0571fe22a7f48b845efbae2e7c7fda171a5))
* **playground:** open only .prs files on server events ([#1044](https://github.com/mrwogu/promptscript/issues/1044)) ([242aaa7](https://github.com/mrwogu/promptscript/commit/242aaa799c7d6f0b1b5f5b7dc194657fe3161ead))
* **resolver:** check every link of a Git registry checkout ([d89a722](https://github.com/mrwogu/promptscript/commit/d89a722cf991de93733d69d0a9d48fe129494402))
* **resolver:** clean the text of failed Git commands ([054c25a](https://github.com/mrwogu/promptscript/commit/054c25a68db77cefefb9c2582be5da6929a2106d))
* **resolver:** keep credentials out of Git errors ([#996](https://github.com/mrwogu/promptscript/issues/996)) ([00ccec2](https://github.com/mrwogu/promptscript/commit/00ccec27bae5f6b4d8a429a3e837c7fb60383ae8))
* **resolver:** keep registry logins out of messages ([e0963f0](https://github.com/mrwogu/promptscript/commit/e0963f034031eeac0dd988098b4a232c7e87c9e8))
* **resolver:** keep vendored Git data out of skill files ([9313d26](https://github.com/mrwogu/promptscript/commit/9313d26cfa86d3e6878cfe822bcf4d3969ee41be))
* **resolver:** read only repository files of a registry import ([69c3696](https://github.com/mrwogu/promptscript/commit/69c3696bfc7bcd1c66771aad5315c9700f95c043))
* **resolver:** read skill folders the same way on every Node version ([f460a62](https://github.com/mrwogu/promptscript/commit/f460a6288413bfd0a094066d3c53c54dad8d74cb))
* **resolver:** refuse Git registry links which leave the repository ([2ae83d3](https://github.com/mrwogu/promptscript/commit/2ae83d3af8f660dfb8be6a33fa3ca38af22f2f14))
* **resolver:** refuse listed skill files from Git folders ([6465bd5](https://github.com/mrwogu/promptscript/commit/6465bd530043985116471887eb27be92ca3c278a))
* **server:** allow PUT and DELETE in CORS preflight ([#1310](https://github.com/mrwogu/promptscript/issues/1310)) ([3ec9768](https://github.com/mrwogu/promptscript/commit/3ec9768770c9b57ddf0b6a183ed090479a384929))
* **server:** keep credentials in the config out of the file API ([#1041](https://github.com/mrwogu/promptscript/issues/1041)) ([66317d0](https://github.com/mrwogu/promptscript/commit/66317d086e4c50af5f675b48268f2facd4c3cd47))

## [1.29.1](https://github.com/mrwogu/promptscript/compare/v1.29.0...v1.29.1) (2026-11-04)


### Bug Fixes

* **formatters:** exit 2 in post hook root guard on claude and factory ([#777](https://github.com/mrwogu/promptscript/issues/777)) ([4d61db6](https://github.com/mrwogu/promptscript/commit/4d61db62dda6bc8e81c8d15d7b41179e0aba3d62)), closes [#776](https://github.com/mrwogu/promptscript/issues/776)

## [1.29.0](https://github.com/mrwogu/promptscript/compare/v1.28.1...v1.29.0) (2026-11-03)


### Features

* **validator:** report duplicate blocks in one file as PS048 ([315cc72](https://github.com/mrwogu/promptscript/commit/315cc726991782b2f2a85bc4ace76383280f3aae))


### Bug Fixes

* **browser-compiler:** apply param defaults to composed phases ([e99cfdb](https://github.com/mrwogu/promptscript/commit/e99cfdbb5fc60d138df094ef9abea575c2455f4f))
* **playground:** merge output plans of all compile passes ([9bac970](https://github.com/mrwogu/promptscript/commit/9bac97033cec993bd101e7ef9eae34f72ce8e5c4))
* **playground:** offer every catalog version in the config panel ([6f02e6c](https://github.com/mrwogu/promptscript/commit/6f02e6c3477a336a03461245349f783c7945817f))
* **playground:** sort managed paths with a compare function ([3c0094a](https://github.com/mrwogu/promptscript/commit/3c0094ad6325b1927854407bd8694196f9d4d386))
* **resolver:** interpolate params of composed skill phases ([d4a4550](https://github.com/mrwogu/promptscript/commit/d4a455065edae47a0494c3181fceb559d42d86db))
* **resolver:** read native sources of an inherited project ([#772](https://github.com/mrwogu/promptscript/issues/772)) ([5020622](https://github.com/mrwogu/promptscript/commit/50206228b1597f0471e476a73ca0e1c87cf4aaee))
* **resolver:** replace only the matched block in native discovery ([f0f0c2f](https://github.com/mrwogu/promptscript/commit/f0f0c2f8f0d88a35b934ca69c3aa3a5fb1f6f91c))
* **resolver:** stamp __baseSource on auto-discovered skills ([59f0d1c](https://github.com/mrwogu/promptscript/commit/59f0d1c15f562c5f0e34483a882bef1ae80184d3))

## [1.28.1](https://github.com/mrwogu/promptscript/compare/v1.28.0...v1.28.1) (2026-11-03)


### Bug Fixes

* **formatters:** fail closed in pre-tool hook root guards ([#768](https://github.com/mrwogu/promptscript/issues/768)) ([674d6c2](https://github.com/mrwogu/promptscript/commit/674d6c2903386f2015c42b763b2c9b129183c37e)), closes [#766](https://github.com/mrwogu/promptscript/issues/766)
* **validator:** skip long camelCase identifiers in PS012 ([#767](https://github.com/mrwogu/promptscript/issues/767)) ([d0cdb96](https://github.com/mrwogu/promptscript/commit/d0cdb96f321c3fa3a6fb46083d69fc1e2f66f329)), closes [#765](https://github.com/mrwogu/promptscript/issues/765)

## [1.28.0](https://github.com/mrwogu/promptscript/compare/v1.27.0...v1.28.0) (2026-11-03)


### Features

* **cli:** reproducible output, verbatim skill resources, --check ([#750](https://github.com/mrwogu/promptscript/issues/750)) ([c7a6a91](https://github.com/mrwogu/promptscript/commit/c7a6a918059ddff481e6cba56340b282981a4bef)), closes [#753](https://github.com/mrwogu/promptscript/issues/753)
* **formatters:** per-target agents and target path tokens ([#751](https://github.com/mrwogu/promptscript/issues/751)) ([15f7d2b](https://github.com/mrwogu/promptscript/commit/15f7d2bd433bc28cf133c4cb0ef9be4151d83724))
* **formatters:** write settings for Claude and Factory targets ([#749](https://github.com/mrwogu/promptscript/issues/749)) ([3e7d223](https://github.com/mrwogu/promptscript/commit/3e7d223d0e88f71c31110f84e7549b61542d5e82))


### Bug Fixes

* **cli:** cover approval directories in CODEOWNERS on every host ([#734](https://github.com/mrwogu/promptscript/issues/734)) ([c0098ca](https://github.com/mrwogu/promptscript/commit/c0098ca11b8a16701b6ccd39653ee8f0eea160f9))
* **cli:** stop publishing types that point at unpublished packages ([#733](https://github.com/mrwogu/promptscript/issues/733)) ([c3bb6bf](https://github.com/mrwogu/promptscript/commit/c3bb6bf0a8bf5ba97d3d182e411b060c97332927))
* **formatters:** keep all markdown as written with postFormat false ([#764](https://github.com/mrwogu/promptscript/issues/764)) ([20719ba](https://github.com/mrwogu/promptscript/commit/20719ba826d3e27af84bf7081ccf64edbeb6d7c0)), closes [#762](https://github.com/mrwogu/promptscript/issues/762)
* **formatters:** keep markdown meaning in Claude and context output ([#760](https://github.com/mrwogu/promptscript/issues/760)) ([3426650](https://github.com/mrwogu/promptscript/commit/34266503903de9fdc5f89173fde5d928d9878f4f))
* **resolver:** merge found skills once and prefer .prs description ([#761](https://github.com/mrwogu/promptscript/issues/761)) ([8569cd3](https://github.com/mrwogu/promptscript/commit/8569cd348f73e026356f04728c28685a9e7f3ff3)), closes [#737](https://github.com/mrwogu/promptscript/issues/737)
* **resolver:** parse agent and command frontmatter as YAML ([#748](https://github.com/mrwogu/promptscript/issues/748)) ([9cddbe6](https://github.com/mrwogu/promptscript/commit/9cddbe6b93185a3ef09d771104af11be2112ced5)), closes [#737](https://github.com/mrwogu/promptscript/issues/737)

## [1.27.0](https://github.com/mrwogu/promptscript/compare/v1.26.0...v1.27.0) (2026-11-02)


### Features

* **cli:** warn on label ids an approval would reject ([#723](https://github.com/mrwogu/promptscript/issues/723)) ([9eddb46](https://github.com/mrwogu/promptscript/commit/9eddb46ab891981410be7366fc9aba3e44322762))
* **cli:** warn when CODEOWNERS does not bind approval roles ([#728](https://github.com/mrwogu/promptscript/issues/728)) ([c261c8a](https://github.com/mrwogu/promptscript/commit/c261c8a2a0e3d0f08d8ac08060f66fa5ccdbbeff))
* **resolver:** keep the parser code as cause of PS2000 ([#721](https://github.com/mrwogu/promptscript/issues/721)) ([77e1d09](https://github.com/mrwogu/promptscript/commit/77e1d09d1d43ade0233b6f117940d4d4eb28eb59))


### Bug Fixes

* **cli:** require Node.js 22.22 or newer ([#719](https://github.com/mrwogu/promptscript/issues/719)) ([5fd8e4c](https://github.com/mrwogu/promptscript/commit/5fd8e4c5ae33c5e5e0a8325ac4e12bcf8ad97ca2))
* **resolver:** omit local paths from composed skill markers ([#699](https://github.com/mrwogu/promptscript/issues/699)) ([54d4f8e](https://github.com/mrwogu/promptscript/commit/54d4f8ef04d98b5b39cc6de09ffb293ed7961982))


### Performance Improvements

* **cli:** read audit blobs with one git cat-file batch ([#722](https://github.com/mrwogu/promptscript/issues/722)) ([cab7876](https://github.com/mrwogu/promptscript/commit/cab7876cb61d705fd375dd8c9b60b8c9b624fb56))

## [1.26.0](https://github.com/mrwogu/promptscript/compare/v1.25.0...v1.26.0) (2026-11-01)


### Features

* **docs:** promote PromptOps on the homepage ([#713](https://github.com/mrwogu/promptscript/issues/713)) ([a488695](https://github.com/mrwogu/promptscript/commit/a488695c1ecf202d00040521e1b69ae5edcaef8a))


### Bug Fixes

* **cli:** audit log events after a broken label and invisible chars ([#712](https://github.com/mrwogu/promptscript/issues/712)) ([797c441](https://github.com/mrwogu/promptscript/commit/797c441cfbe1b46f2e6910881faa4485b0f5f72d))
* **cli:** ship the LICENSE file in the npm package ([#701](https://github.com/mrwogu/promptscript/issues/701)) ([409d296](https://github.com/mrwogu/promptscript/commit/409d2960004c36f097af5bc2075a4f66f001a073))

## [1.25.0](https://github.com/mrwogu/promptscript/compare/v1.24.0...v1.25.0) (2026-11-01)


### Features

* **cli:** add a versioned schema for prs validate --format json ([#698](https://github.com/mrwogu/promptscript/issues/698)) ([bb83386](https://github.com/mrwogu/promptscript/commit/bb83386c88a23fbbdabc46af24a98a8ce1b08d6a))
* **cli:** add experiment events to audit log ([#676](https://github.com/mrwogu/promptscript/issues/676)) ([44faec8](https://github.com/mrwogu/promptscript/commit/44faec84a03bfdc64efc2d38cf000f4bac21b392))
* **cli:** add prs release split ([#652](https://github.com/mrwogu/promptscript/issues/652)) ([b2a7f1d](https://github.com/mrwogu/promptscript/commit/b2a7f1da0aea080af2e097dacad0e6935baf4611))
* **cli:** cap experiment weights with approval ceilings ([#657](https://github.com/mrwogu/promptscript/issues/657)) ([5345281](https://github.com/mrwogu/promptscript/commit/5345281d54e8453e3357886dcdc528c619f5b99c))
* **cli:** define the stable JSON output of prs commands ([#697](https://github.com/mrwogu/promptscript/issues/697)) ([3280a13](https://github.com/mrwogu/promptscript/commit/3280a13fc46fe9c3e69f50a5033ecd587de02e47))
* **cli:** flag labelled prompts on retiring models ([#660](https://github.com/mrwogu/promptscript/issues/660)) ([790e31b](https://github.com/mrwogu/promptscript/commit/790e31b6134e9c7e385cd588398dbbf2efbb040c))
* **cli:** run eval suites against a release label ([#649](https://github.com/mrwogu/promptscript/issues/649)) ([a80020f](https://github.com/mrwogu/promptscript/commit/a80020f6a22773609c39d24eed85bc994fa989d7))
* **cli:** write model pricing next to release bundles ([#642](https://github.com/mrwogu/promptscript/issues/642)) ([9e263a7](https://github.com/mrwogu/promptscript/commit/9e263a74bbc53ed193a9208568eea4ef2262e2b4))
* **core:** add release label v2 with weighted variants ([#644](https://github.com/mrwogu/promptscript/issues/644)) ([26930b1](https://github.com/mrwogu/promptscript/commit/26930b16f7ea66a5cfe6db788f6b54935bc2f113))
* **docs:** move the promo video right under the homepage hero ([#659](https://github.com/mrwogu/promptscript/issues/659)) ([19e211d](https://github.com/mrwogu/promptscript/commit/19e211df8dd4e69090320a0a92074a3dde05e929))
* **docs:** play the promo video on the homepage instead of YouTube ([#655](https://github.com/mrwogu/promptscript/issues/655)) ([37ef925](https://github.com/mrwogu/promptscript/commit/37ef925a83a912a25f5c14b47c293c88a531b3cd))
* **eval:** add the llm-judge assertion and human labels ([#653](https://github.com/mrwogu/promptscript/issues/653)) ([eeb5c59](https://github.com/mrwogu/promptscript/commit/eeb5c591048ba96221fdd6734105306bc8da9c0a))
* **eval:** import production samples with a PII scrub ([#648](https://github.com/mrwogu/promptscript/issues/648)) ([592defb](https://github.com/mrwogu/promptscript/commit/592defbe0d4e6aa9016a451dca5a152c7ac3100d))
* **runtime:** add OpenTelemetry spans and feedback ([#650](https://github.com/mrwogu/promptscript/issues/650)) ([2976947](https://github.com/mrwogu/promptscript/commit/29769474229f52d3f14b797533bdb1d64eaf0463))
* **runtime:** assign label variants by a sticky key ([#646](https://github.com/mrwogu/promptscript/issues/646)) ([da534f5](https://github.com/mrwogu/promptscript/commit/da534f52160923e21ecfc884a59d64fbdc36a950))
* **validator:** add the max-experiment-weight policy kind ([#647](https://github.com/mrwogu/promptscript/issues/647)) ([4b1e17e](https://github.com/mrwogu/promptscript/commit/4b1e17ecf02e6516ed728c150a15119bec0720cb))


### Bug Fixes

* **cli:** accept dot and underscore in approver handles ([#641](https://github.com/mrwogu/promptscript/issues/641)) ([30ca09d](https://github.com/mrwogu/promptscript/commit/30ca09d2cc4ad5e63c604d5e820ad41d6a601b9e))
* **cli:** compile judge rubrics for eval runs on a label ([#679](https://github.com/mrwogu/promptscript/issues/679)) ([2a13947](https://github.com/mrwogu/promptscript/commit/2a139477155fb2d0f0a90ee6c83ec82926904ac4))
* **cli:** read approval records with one git cat-file batch ([#643](https://github.com/mrwogu/promptscript/issues/643)) ([b8bc1d0](https://github.com/mrwogu/promptscript/commit/b8bc1d03473de31df399dc2161e862bc217a728a))

## [1.24.0](https://github.com/mrwogu/promptscript/compare/v1.23.0...v1.24.0) (2026-10-29)


### Features

* **cli:** add prs audit log ([#638](https://github.com/mrwogu/promptscript/issues/638)) ([b4b7477](https://github.com/mrwogu/promptscript/commit/b4b7477b34bcfcc04ea2441b00086dc51d5aec55))
* **cli:** add prs eval run and compare ([#637](https://github.com/mrwogu/promptscript/issues/637)) ([fe298df](https://github.com/mrwogu/promptscript/commit/fe298dfe986041f46674206f82877c614efe6c24))

## [1.23.0](https://github.com/mrwogu/promptscript/compare/v1.22.0...v1.23.0) (2026-10-27)


### Features

* **cli:** add prs approve ([#606](https://github.com/mrwogu/promptscript/issues/606)) ([ba7cddd](https://github.com/mrwogu/promptscript/commit/ba7cddd3acd092e9087532195b767850807c43ef))
* **cli:** add prs fmt to format .prs files with the printer ([#559](https://github.com/mrwogu/promptscript/issues/559)) ([ac1f3aa](https://github.com/mrwogu/promptscript/commit/ac1f3aa3d3886b03572a25364d1874b55361142d))
* **cli:** add prs release build, promote, rollback and status ([#592](https://github.com/mrwogu/promptscript/issues/592)) ([66741d0](https://github.com/mrwogu/promptscript/commit/66741d00c016f8647ce04bf688014aab63a8559d))
* **cli:** check release labels against a base ref ([#607](https://github.com/mrwogu/promptscript/issues/607)) ([acd65b7](https://github.com/mrwogu/promptscript/commit/acd65b7b95a10f02da3f5ee49d39ccca1bd2384d))
* **cli:** enforce governance gates on release promote ([#623](https://github.com/mrwogu/promptscript/issues/623)) ([69dcb0f](https://github.com/mrwogu/promptscript/commit/69dcb0f3452169509b810354634538f8937a7904)), closes [#587](https://github.com/mrwogu/promptscript/issues/587)
* **cli:** generate CODEOWNERS from governance ([#612](https://github.com/mrwogu/promptscript/issues/612)) ([e340d0f](https://github.com/mrwogu/promptscript/commit/e340d0f4794ae8c03bc858460a24bd50fe3b2987))
* **cli:** read the system config under the user config ([#545](https://github.com/mrwogu/promptscript/issues/545)) ([114e0d0](https://github.com/mrwogu/promptscript/commit/114e0d088d2f3d1a4af2b8d13c431f9a9ca220c2))
* **cli:** support extends in promptscript.yaml ([#547](https://github.com/mrwogu/promptscript/issues/547)) ([503e176](https://github.com/mrwogu/promptscript/commit/503e176d701774e6bfb8f610062f374113669b3e))
* **core:** add eval types, schemas and model pricing ([#588](https://github.com/mrwogu/promptscript/issues/588)) ([1c32f43](https://github.com/mrwogu/promptscript/commit/1c32f43817b19a88278b4123cbbab03f9975ea6c))
* **core:** add governance config and approval record types ([#596](https://github.com/mrwogu/promptscript/issues/596)) ([9621602](https://github.com/mrwogu/promptscript/commit/9621602e21db6f3457b01f3a28fa29e7212c50af))
* **core:** add prompt bundle contracts and conformance vectors ([#567](https://github.com/mrwogu/promptscript/issues/567)) ([0484384](https://github.com/mrwogu/promptscript/commit/04843843f42817bcc327994646b6251f820642f5))
* **core:** add release config, label schema and render vectors ([#584](https://github.com/mrwogu/promptscript/issues/584)) ([849e6c5](https://github.com/mrwogu/promptscript/commit/849e6c50bbf17e42e00d8ea9dfe8a97fd14a7fc8))
* **eval:** add the eval package with datasets, suites and assertions ([#599](https://github.com/mrwogu/promptscript/issues/599)) ([0e4d3c4](https://github.com/mrwogu/promptscript/commit/0e4d3c4a14c6e4264bd507d52c9eadbfd4f716b4))
* **eval:** run suites against providers with a replay cache ([#609](https://github.com/mrwogu/promptscript/issues/609)) ([a9d6c62](https://github.com/mrwogu/promptscript/commit/a9d6c621a6daf56d75dd4bc89f1b35f7cccca7e6))
* **formatters:** add bundle and prompt-text targets for prompts ([#573](https://github.com/mrwogu/promptscript/issues/573)) ([f66b3fa](https://github.com/mrwogu/promptscript/commit/f66b3fa0261c28f645b5e247d8f722653eb6781c))
* **parser:** keep blank lines and wrap arrays in the printer ([#566](https://github.com/mrwogu/promptscript/issues/566)) ([c8e7854](https://github.com/mrwogu/promptscript/commit/c8e78542d6150caf726fb752552afd624fe179a6))
* **playground:** preview prompt bundles and add prompt examples ([#576](https://github.com/mrwogu/promptscript/issues/576)) ([0ac7c05](https://github.com/mrwogu/promptscript/commit/0ac7c05d152fc94a2fe27453ee126f6e4e7ada5c))
* **runtime:** add a Node example that renders the prod label ([#613](https://github.com/mrwogu/promptscript/issues/613)) ([a04b3a9](https://github.com/mrwogu/promptscript/commit/a04b3a9ad98a4822d513a655d39d974841df7c94))
* **runtime:** add the prompt runtime package ([#595](https://github.com/mrwogu/promptscript/issues/595)) ([1b26021](https://github.com/mrwogu/promptscript/commit/1b26021563c5cd5453b9bf34c776976425cc8545))
* **validator:** add the prompts block with slot validation ([#569](https://github.com/mrwogu/promptscript/issues/569)) ([30158c1](https://github.com/mrwogu/promptscript/commit/30158c10d9288728118ed0f48f8ea256834a3dee))
* **validator:** evaluate governance policies on prompts ([#604](https://github.com/mrwogu/promptscript/issues/604)) ([c4979df](https://github.com/mrwogu/promptscript/commit/c4979df3d7ae91104c962846bdf46e8ca49bf2dc))


### Bug Fixes

* **cli:** drop temperature from the application prompt examples ([#583](https://github.com/mrwogu/promptscript/issues/583)) ([611ba7c](https://github.com/mrwogu/promptscript/commit/611ba7cf89ea406e51d8ff9aa7894cc79ab5a422))
* **cli:** keep base policies under extends, never skip them in check ([#586](https://github.com/mrwogu/promptscript/issues/586)) ([ff8e75e](https://github.com/mrwogu/promptscript/commit/ff8e75e13b37323def46a4ec9d77474d593d1f95))
* **cli:** resolve registry aliases from the user config ([#544](https://github.com/mrwogu/promptscript/issues/544)) ([2caf19b](https://github.com/mrwogu/promptscript/commit/2caf19bbbc5b204b95b31f398327587cccd06bcc))
* **core:** refuse reserved keys in deepMerge ([#618](https://github.com/mrwogu/promptscript/issues/618)) ([b8741e9](https://github.com/mrwogu/promptscript/commit/b8741e9c1086031fe792f4caf9d0ab3bd9851ce3)), closes [#597](https://github.com/mrwogu/promptscript/issues/597)
* **parser:** decode string escapes in a single pass ([#615](https://github.com/mrwogu/promptscript/issues/615)) ([417fba6](https://github.com/mrwogu/promptscript/commit/417fba638a2fc6664c06e6f16d8407ede3a7f163))
* **playground:** show every file a target emitted in its output tab ([#632](https://github.com/mrwogu/promptscript/issues/632)) ([965305e](https://github.com/mrwogu/promptscript/commit/965305e6f13d13e7f165a1c7fc09ebe5ae64d537))
* **resolver:** make the layer-boundary policy fire ([#548](https://github.com/mrwogu/promptscript/issues/548)) ([0aba86b](https://github.com/mrwogu/promptscript/commit/0aba86b42cfb4c2be103c69652ffef4afb3af1ba))
* **runtime:** harden the prompt client cache, callbacks and options ([#598](https://github.com/mrwogu/promptscript/issues/598)) ([67bb864](https://github.com/mrwogu/promptscript/commit/67bb86489a3e07e7ffd4452d808f3ccc75c61932))
* **runtime:** refuse files with a BOM or behind a link like the CLI ([#619](https://github.com/mrwogu/promptscript/issues/619)) ([c24129b](https://github.com/mrwogu/promptscript/commit/c24129bfef15d071dc0700434aca83b5e0692110)), closes [#611](https://github.com/mrwogu/promptscript/issues/611)
* **server:** restrict file routes to source globs ([#542](https://github.com/mrwogu/promptscript/issues/542)) ([12d8c72](https://github.com/mrwogu/promptscript/commit/12d8c7247f64fd776bff5ccd253830d693bcae5d))
* **validator:** scan text under resources keys outside [@skills](https://github.com/skills) ([#562](https://github.com/mrwogu/promptscript/issues/562)) ([2faa2d4](https://github.com/mrwogu/promptscript/commit/2faa2d468bcb9110466a346b5ac7c67796a9f5c4))
* **validator:** skip resolver metadata in the content scans ([#610](https://github.com/mrwogu/promptscript/issues/610)) ([c095ad9](https://github.com/mrwogu/promptscript/commit/c095ad9bfde0289b975cf33c584d763400bf0fab))

## [1.22.0](https://github.com/mrwogu/promptscript/compare/v1.21.0...v1.22.0) (2026-10-18)


### Features

* **core:** add Claude Sonnet 5.5, Haiku 5.5 and GPT-6.1 Sol ([#537](https://github.com/mrwogu/promptscript/issues/537)) ([7e804f0](https://github.com/mrwogu/promptscript/commit/7e804f01055415fe2df5cd976515adb46f71589a))
* **docs:** add Astro Starlight docs site in apps/docs ([77c6041](https://github.com/mrwogu/promptscript/commit/77c60410b7f837606ba5c6345a1994a81043259e))
* **docs:** add copy page and Markdown links under titles ([cf7048c](https://github.com/mrwogu/promptscript/commit/cf7048cd7e83a877252f98a91f0e073e33a40fee))
* **docs:** add homepage FAQ data and refresh OG image ([2f90807](https://github.com/mrwogu/promptscript/commit/2f90807cf53afb84f05f07782ba1d9177e574bc7))
* **docs:** add motion, stats and dark security band to homepage ([ff31ebe](https://github.com/mrwogu/promptscript/commit/ff31ebe3daad2809b8dd8e3978d33c26e1712679))
* **docs:** add section tabs under the header ([c1ccddf](https://github.com/mrwogu/promptscript/commit/c1ccddf1c85a3b1282164a2ae8e8905df1257a99))
* **docs:** add site footer with author and project links ([9c107e2](https://github.com/mrwogu/promptscript/commit/9c107e2f01abe99a47a0eec09bc38cf42822b0cd))
* **docs:** add skill, models, params and registry to homepage ([3f179dd](https://github.com/mrwogu/promptscript/commit/3f179dd0b905d7ab94fdd433051c230c38a77093))
* **docs:** clearer sidebar groups and paging inside tabs ([a68d705](https://github.com/mrwogu/promptscript/commit/a68d7056b6f9486495d9c469329657017545e6e7))
* **docs:** compile playground snippets live in the docs ([0f0e98e](https://github.com/mrwogu/promptscript/commit/0f0e98eba8f52ab0a8e18a28f2f21a57aa898da0))
* **docs:** generate a page for every target platform ([952c3ef](https://github.com/mrwogu/promptscript/commit/952c3effb90ebaab6fe6941ad797d819b5fc9e45))
* **docs:** lead homepage with benefits, security and skills ([110f7c2](https://github.com/mrwogu/promptscript/commit/110f7c2b5d29f48a50d1de57bcf542ee22f2c8c7))
* **docs:** replace hero diagram with one-source visual ([a46d594](https://github.com/mrwogu/promptscript/commit/a46d594eb5cb3881410d3b63e3fc74e9a39bbb6c))
* **docs:** restore llms.txt, Markdown pages and add structured data ([53dc87a](https://github.com/mrwogu/promptscript/commit/53dc87a762bbdbb355b954e9b47b736c5f59c890))
* **docs:** serve hub pages as clean Markdown for agents ([0ba79e9](https://github.com/mrwogu/promptscript/commit/0ba79e9b015c463f1e916fc208490248feb48042))
* **docs:** sharpen homepage copy, add trust section and FAQ ([01f7453](https://github.com/mrwogu/promptscript/commit/01f745341ddce3fa934ff5fb6a6d737d8e777e3d))
* **docs:** show agents, MCP servers and plugins on homepage ([2983f58](https://github.com/mrwogu/promptscript/commit/2983f587d09b7acb49490b1352f4a596b9881031))
* **docs:** show GitHub stars and npm downloads from build ([e5f6d6b](https://github.com/mrwogu/promptscript/commit/e5f6d6bd303f279518d3daa60e6d45d3303d90ee))
* **docs:** show inheritance and generated features in hero ([2bd9f37](https://github.com/mrwogu/promptscript/commit/2bd9f37bc62f1996c1fac7e4d32a76c81f73af6a))
* **docs:** show prs skills on the homepage ([81a90fa](https://github.com/mrwogu/promptscript/commit/81a90fad0b45791aa972c938ba4cb278d837b58e))
* **playground:** link header back to the docs sections ([81cb0ff](https://github.com/mrwogu/promptscript/commit/81cb0ff1a71aee827255b88ee5bcab92b5d19fe1))


### Bug Fixes

* **ci:** let the model drift commit skip the pre-commit hook ([#534](https://github.com/mrwogu/promptscript/issues/534)) ([8c1ea52](https://github.com/mrwogu/promptscript/commit/8c1ea524bfa2e1f0db503499f6ea847398543d63))
* **ci:** run CI on the model drift pull request ([#538](https://github.com/mrwogu/promptscript/issues/538)) ([7fdb06c](https://github.com/mrwogu/promptscript/commit/7fdb06c9f14b47dcff308ffd430070154e7ccd19))
* **core:** stop drafting OpenRouter snapshot names as API ids ([#539](https://github.com/mrwogu/promptscript/issues/539)) ([eb484b0](https://github.com/mrwogu/promptscript/commit/eb484b07f28f4bbc92de56942b55ae2ed0e3070d))
* **deps:** bump stale overrides to patched versions ([538a3fd](https://github.com/mrwogu/promptscript/commit/538a3fd1b14b600cc2a7f648863fbbd0ddca75bb))
* **docs:** address Sonar findings in sidebar and git helpers ([5086c9a](https://github.com/mrwogu/promptscript/commit/5086c9aa8e44c92cc433800652e5eea6aa493e17))
* **docs:** keep code, frontmatter paging and copy errors intact ([c4fed7c](https://github.com/mrwogu/promptscript/commit/c4fed7c8daa8067512ab48d4d8726300808fe1c0))
* **docs:** meet contrast and lint rules flagged by Sonar ([5f70547](https://github.com/mrwogu/promptscript/commit/5f705478199b97188977e110f983894bf5c5259c))
* **docs:** merge duplicate theme selectors flagged by Sonar ([47f5b34](https://github.com/mrwogu/promptscript/commit/47f5b34137bf9a8528948e2916ea83b81e058520))
* **docs:** render homepage as raw HTML at the old sizes ([48202e8](https://github.com/mrwogu/promptscript/commit/48202e8da827d62af0706aed1408ee57a1e1c424))
* **docs:** resolve Sonar findings and cover homepage motion ([4c5fae1](https://github.com/mrwogu/promptscript/commit/4c5fae135c4a0c97f86959293cb1ca226c0b172e))
* **docs:** resolve Sonar findings in homepage hero ([08cfc98](https://github.com/mrwogu/promptscript/commit/08cfc98594275eb55c64c8368d798f4d973d1b56))
* **docs:** resolve Sonar findings in OG template and CSS ([6b4243e](https://github.com/mrwogu/promptscript/commit/6b4243eafbd18966f1295a749e58b9e7405a0220))
* **docs:** stop platform marquee when reduced motion is on ([484a858](https://github.com/mrwogu/promptscript/commit/484a858b44e5eb47ccae8f0894c5456e63754a07))
* **docs:** strip card markup without regex backtracking ([48c8782](https://github.com/mrwogu/promptscript/commit/48c8782851a6928cf2bb3cb030c4d85649097464))
* **formatters:** warn when a target drops skills, MCP or plugins ([#535](https://github.com/mrwogu/promptscript/issues/535)) ([53ccd00](https://github.com/mrwogu/promptscript/commit/53ccd00c68d3dd63bca573463210e3ef5ca2269b))
* **resolver:** upgrade simple-git to 4.0.2 ([#540](https://github.com/mrwogu/promptscript/issues/540)) ([0da65be](https://github.com/mrwogu/promptscript/commit/0da65be455e9714021c0d807760ec7e446b26c3a))

## [1.21.0](https://github.com/mrwogu/promptscript/compare/v1.20.0...v1.21.0) (2026-09-29)


### Features

* **cli:** read models config from promptscript.yaml ([f6a6f9a](https://github.com/mrwogu/promptscript/commit/f6a6f9a15b7584ea642e44ca5f252f873d661881))
* **compiler:** pass models config to formatters and validator ([b23893e](https://github.com/mrwogu/promptscript/commit/b23893e1a71c3b6afce81db8fc668d949cb6c519))
* **core:** add model catalog with built-in model profiles ([c0ce526](https://github.com/mrwogu/promptscript/commit/c0ce52658af9ac2a16d9fd60af516edcfa5ea269))
* **core:** detect model catalog drift against OpenRouter ([7e781da](https://github.com/mrwogu/promptscript/commit/7e781da3ad9a6ed9a41ced9b61d272968ac30b75))
* **formatters:** map agent and skill models to native names ([4249f55](https://github.com/mrwogu/promptscript/commit/4249f55aa59ddb2040b1d5f8b5f67835b4fa5c51))
* **playground:** add a model catalog example ([f090b38](https://github.com/mrwogu/promptscript/commit/f090b38054145e58a2d94fed3a28a63823bc7309))
* **validator:** add PS041 rule for model references ([ba36d0e](https://github.com/mrwogu/promptscript/commit/ba36d0e860b3787a1dc4f34bb69b8079308c95e1))
* **validator:** link the model list from PS041 suggestions ([c49f9df](https://github.com/mrwogu/promptscript/commit/c49f9dfcfe4308c3d591bcb7b6c391e3e61621ef))


### Bug Fixes

* **cli:** drop /latest from docs and schema URLs ([1370c94](https://github.com/mrwogu/promptscript/commit/1370c94ba719cbf2d0df486d115e4bca13c3c361))
* **core:** keep the Claude 3.x era display names ([2171d09](https://github.com/mrwogu/promptscript/commit/2171d09c68ba1f114426d89a8f082bbecd92a0f7))
* **core:** satisfy strict typecheck in the drift spec ([4a96871](https://github.com/mrwogu/promptscript/commit/4a968717f98b84c1a71fd00683b8b92cdee2c369))
* **formatters:** map block-scalar skill models ([574f4e1](https://github.com/mrwogu/promptscript/commit/574f4e18fe483312a9264d0a4125950b60e550b6))
* **formatters:** parse quoted keys and comments in skill models ([b19cbf5](https://github.com/mrwogu/promptscript/commit/b19cbf5dd190f754bf6bc586ceaf0629934f123d))

## [1.20.0](https://github.com/mrwogu/promptscript/compare/v1.19.1...v1.20.0) (2026-09-23)


### Features

* **ci:** badge examples that are meant to fail ([dfcdb9d](https://github.com/mrwogu/promptscript/commit/dfcdb9d675cc15ef5fd22e15dd8e1bca6d522852)), closes [#500](https://github.com/mrwogu/promptscript/issues/500)
* **ci:** emit title and description frontmatter on API pages ([7cf4ff1](https://github.com/mrwogu/promptscript/commit/7cf4ff1f4ccefab41fac9aa448a2fdf075ba8e1c)), closes [#475](https://github.com/mrwogu/promptscript/issues/475)
* **ci:** supply imported files in the playground state ([2e9c904](https://github.com/mrwogu/promptscript/commit/2e9c9041bade88288113227baef6b8e51c9380cd)), closes [#500](https://github.com/mrwogu/promptscript/issues/500)
* **cli:** detect runtime and embed version and skill ([8ad47e8](https://github.com/mrwogu/promptscript/commit/8ad47e8c8a99c3991bfd530d28ccaa15b71f0788))
* **cli:** port managed output ops to spawnable worker ([cd0e759](https://github.com/mrwogu/promptscript/commit/cd0e7594e439c9514f6a6f43259e69d37cdadc24))
* **telemetry:** report runtime and flush via self-invocation ([d1d3ef2](https://github.com/mrwogu/promptscript/commit/d1d3ef2995f09e4bb2bc5bb7074be6cfd15c18d1))
* **validator:** add import excludes and allowed patterns ([599a785](https://github.com/mrwogu/promptscript/commit/599a78545037e3e26065a048ae47d10691440faf))


### Bug Fixes

* **browser-compiler:** alias node path imports ([531d21d](https://github.com/mrwogu/promptscript/commit/531d21d70d124d1099189b8b561c5b53c830561b))
* **ci:** gate playground badges on a real compile ([5e8bf1e](https://github.com/mrwogu/promptscript/commit/5e8bf1e28a2b31e6769a0caaefc15b83c74eed42)), closes [#500](https://github.com/mrwogu/promptscript/issues/500)
* **ci:** never badge an example the page calls wrong ([df04434](https://github.com/mrwogu/promptscript/commit/df0443486228a2696b4a1b1e2780cf2f1963448b)), closes [#500](https://github.com/mrwogu/promptscript/issues/500)
* **ci:** normalize path separators in frontmatter script ([ee31403](https://github.com/mrwogu/promptscript/commit/ee314030480777f430c4f2e302bc75847ab09239))
* **ci:** read the whole parameterized import target ([485b02d](https://github.com/mrwogu/promptscript/commit/485b02d3a472187846fc5086263584a8438b77c6)), closes [#500](https://github.com/mrwogu/promptscript/issues/500)
* **ci:** skip fences that teach good and bad at once ([ce8828c](https://github.com/mrwogu/promptscript/commit/ce8828c22fec15b97b9d7d67962b7656f67e7865)), closes [#500](https://github.com/mrwogu/promptscript/issues/500)
* **ci:** sync copilot instructions with the compiled output ([7e325f8](https://github.com/mrwogu/promptscript/commit/7e325f87b120845b3ef361ea1ce7ca5296767222))
* **cli:** detect runtime before probing for the worker ([14ac331](https://github.com/mrwogu/promptscript/commit/14ac331762f676d64f533db86400de142b73b3b1))
* **cli:** externalize fastify rate-limit plugin ([a65a442](https://github.com/mrwogu/promptscript/commit/a65a4429e45d8ca54eb296cee8b1f300e4862a60))
* **cli:** fail deno bundle check without prs bin ([f74b0bd](https://github.com/mrwogu/promptscript/commit/f74b0bd6f924b5509cb3135f0c0106b1655e2617))
* **cli:** fail the deno bundle check on an unreadable manifest ([4855c49](https://github.com/mrwogu/promptscript/commit/4855c4911b8ede878c9b506065da8a0186233bcd))
* **cli:** grant flush child reads on PROMPTSCRIPT_CONFIG dir ([d7bf94c](https://github.com/mrwogu/promptscript/commit/d7bf94c5f22081cc3ce65604ad55e2a50cff047e))
* **cli:** preserve loader for source worker ([e0ca59c](https://github.com/mrwogu/promptscript/commit/e0ca59c8121fdad935a2e54af92f81e11bc23694))
* **cli:** report failure when managed cleanup cannot run ([013c05a](https://github.com/mrwogu/promptscript/commit/013c05addacce35a7a8d97f6adbe112182828d60))
* **cli:** resolve forwarded loader specifiers for the worker ([ba85ded](https://github.com/mrwogu/promptscript/commit/ba85deda5c494ce39fbc59a07e232c60c5c192ec))
* **cli:** scope the deno flush child to the sys calls it makes ([37eea05](https://github.com/mrwogu/promptscript/commit/37eea05033085733f9eb19c4062f278429864f63))
* **cli:** sync embedded skill after rebase ([16b03d6](https://github.com/mrwogu/promptscript/commit/16b03d6a3fd1a0e298965944d46135b6526d0029))
* **telemetry:** report Deno runtime version ([f552d59](https://github.com/mrwogu/promptscript/commit/f552d59e22f0c1a07e2aa972dc5144c0e1461fc2))
* **validator:** enforce exclude commit binding and union entries ([5ee9872](https://github.com/mrwogu/promptscript/commit/5ee987201252babba0688080064700467dfe67f1))
* **validator:** harden import exclusions ([60ef9c3](https://github.com/mrwogu/promptscript/commit/60ef9c37c8311d91adf71b162e3099eea74375e0)), closes [#489](https://github.com/mrwogu/promptscript/issues/489)
* **validator:** keep import key normalization linear ([239a0c2](https://github.com/mrwogu/promptscript/commit/239a0c2683b4c0714f84807d040e4663f864d70f))

## [1.19.1](https://github.com/mrwogu/promptscript/compare/v1.19.0...v1.19.1) (2026-09-21)


### Bug Fixes

* **ci:** harden playground links script and gate drift in CI ([ac53736](https://github.com/mrwogu/promptscript/commit/ac5373624e827006afef2228deb5c7db25d6d452)), closes [#472](https://github.com/mrwogu/promptscript/issues/472)
* **ci:** install Git in Alpine examples ([718eab5](https://github.com/mrwogu/promptscript/commit/718eab5c04709e7055af0909915217c2e48b0465))
* **cli:** allow lock to add registry pins ([07ff7e1](https://github.com/mrwogu/promptscript/commit/07ff7e152752f0a690193eeabb29669c9a893be0))
* **cli:** allow partial locked registry caches ([d7775ce](https://github.com/mrwogu/promptscript/commit/d7775cedd390d36b9d1c4e9fbd201ad8efcf907e))
* **cli:** hint prs lock and verify sparse caches in resolve ([85969bd](https://github.com/mrwogu/promptscript/commit/85969bddd39e1b68627823cdfd3f9d4483e0c60b))
* **cli:** scan all remote composition references ([1d3e7b3](https://github.com/mrwogu/promptscript/commit/1d3e7b30df3d5635113983801ce4fa0f617109e2))
* **formatters:** render [@context](https://github.com/context) text once and keep lists flat ([71a88f4](https://github.com/mrwogu/promptscript/commit/71a88f4c48abfb61481dacfc44d1585b2531c780)), closes [#470](https://github.com/mrwogu/promptscript/issues/470)
* **parser:** strip common indent from text blocks ([7751cc1](https://github.com/mrwogu/promptscript/commit/7751cc1b25b88d63e3bb480f9fcfb277c608e9cb))
* **playground:** skip links for multi-file examples ([13fea9a](https://github.com/mrwogu/promptscript/commit/13fea9acfc167dc265927c44689bf07803f4dcce))
* **resolver:** accept sparse worktree config in cache verification ([910a596](https://github.com/mrwogu/promptscript/commit/910a5968ff5f13f72f0224efff9982cb19ab1077))
* **resolver:** hint prs lock for unpinned dependency errors ([2b65481](https://github.com/mrwogu/promptscript/commit/2b65481cbce22b08210cb9deda8479d2512896a3))
* **resolver:** parse Git config booleans ([c9e5739](https://github.com/mrwogu/promptscript/commit/c9e5739fd901c92b83061456db60e3e48b8c3b81))

## [1.19.0](https://github.com/mrwogu/promptscript/compare/v1.18.1...v1.19.0) (2026-09-18)


### Features

* **cli:** accept local paths in prs skills add ([828d566](https://github.com/mrwogu/promptscript/commit/828d5661d8a03b0aebfe594555c39c12b6bea5e8)), closes [#457](https://github.com/mrwogu/promptscript/issues/457)
* **cli:** add resource-only compile and global output safety ([f84d731](https://github.com/mrwogu/promptscript/commit/f84d731ff1965636ae0735bf6ee1898fa799b4f8))
* **compiler:** pass external content roots to validator ([d937597](https://github.com/mrwogu/promptscript/commit/d937597ca98f9f2eb271a61a2a51f381c39034f1))
* **core:** add [@agents](https://github.com/agents) field capability matrix ([9863fb8](https://github.com/mrwogu/promptscript/commit/9863fb899ea30b86e48cbe8f5e5fe9acd50dc9de))
* **core:** add validation.scanExternalContent option ([20f3df4](https://github.com/mrwogu/promptscript/commit/20f3df4e9f533ed6e36875315ba0d937f10023d2))
* **core:** classify opencode plugin hooks as native ([6ced3cb](https://github.com/mrwogu/promptscript/commit/6ced3cb10f6acdcaaab1246cd96def6b56fe93d4))
* **core:** constrain output.resources to resource kinds ([c252c85](https://github.com/mrwogu/promptscript/commit/c252c8541cf9deb4dc969b5ba945bdf987a3c8aa))
* **formatters:** add gitlab-duo target ([8527181](https://github.com/mrwogu/promptscript/commit/852718127218f646dd62b370cd563a5fa8111e9a)), closes [#460](https://github.com/mrwogu/promptscript/issues/460)
* **formatters:** generate opencode lifecycle plugin from [@hooks](https://github.com/hooks) ([fa9e03a](https://github.com/mrwogu/promptscript/commit/fa9e03afd465c5b8f194569426d058e3da9b6b58))
* **formatters:** warn when [@agents](https://github.com/agents) fields are dropped by a target ([29342e5](https://github.com/mrwogu/promptscript/commit/29342e5bc06a55772b68e6e2f6e51f5106ac0c86))
* **playground:** match opencode plugin outputs ([9e1ef82](https://github.com/mrwogu/promptscript/commit/9e1ef82e027b6e9805266b860dc03def13f2260d))


### Bug Fixes

* **cli:** clarify AI migration next steps ([ce2a4cd](https://github.com/mrwogu/promptscript/commit/ce2a4cdaa165da986ef9670eb149385e75ff6853))
* **cli:** harden local skills add after review ([4de4010](https://github.com/mrwogu/promptscript/commit/4de401016a851dbe50d4dc1972d8bb9585c6e411))
* **cli:** honor output.resources behind empty flag default ([9f35e8e](https://github.com/mrwogu/promptscript/commit/9f35e8e85a4a2fb5542eb2ecf9092a9bbba9e5bb))
* **cli:** rewrite tmp paths in remote skill messages ([d035044](https://github.com/mrwogu/promptscript/commit/d035044ecbb19cbc0c6925412e2d179fb580cad6))
* **core:** classify relocated skill outputs as skills ([abd8af6](https://github.com/mrwogu/promptscript/commit/abd8af6389b8444a2a74502ea30e9b9e577630c3))
* **core:** harden resource classification and matrix validation ([48c7fa6](https://github.com/mrwogu/promptscript/commit/48c7fa6d80c14cd7ec78413610633ea330bd137a))
* **core:** keep KNOWN_TARGETS literal for exhaustiveness ([3287b66](https://github.com/mrwogu/promptscript/commit/3287b6673c43521d89bf9b67515ad1e09c8157f7))
* **formatters:** gate multifile skills behind skillsInMultifile ([10cb337](https://github.com/mrwogu/promptscript/commit/10cb33770b9c87f33375ac3eeff09a6eef31bde0))
* **formatters:** harden opencode hook runtime ([ef159e3](https://github.com/mrwogu/promptscript/commit/ef159e3b6de4fbb8a2ae4ab0c187c980aeaad7f7))
* **formatters:** keep agent warnings and codex mcp names ([b7c0f52](https://github.com/mrwogu/promptscript/commit/b7c0f527960a71a483c9199b7f1004b5560ded95))
* **formatters:** preserve imported root skill paths ([2f4d4da](https://github.com/mrwogu/promptscript/commit/2f4d4da8e31ebf33654ad3a57c6be051626b2448))
* **formatters:** quote dotted mcp server names in codex TOML ([65572c0](https://github.com/mrwogu/promptscript/commit/65572c0a4a1be81c0ae2094109a5824b0247b0c7))
* **playground:** filter outputs by formatter ownership ([cd04cd2](https://github.com/mrwogu/promptscript/commit/cd04cd29dfcb80958411cd3c6a8bc017d91434ca))
* **resolver:** add sparse registry clones and configurable timeout ([734c3e1](https://github.com/mrwogu/promptscript/commit/734c3e166b71e5ac81c92e4bb18e55ad1f07f8c2))
* **resolver:** address CodeRabbit review on sparse clone cone handling ([dcde8cb](https://github.com/mrwogu/promptscript/commit/dcde8cb96309cdecad58b3d7e5528793a3580b9e))
* **resolver:** carry real source paths in synthesized skill nodes ([08814ca](https://github.com/mrwogu/promptscript/commit/08814caa15b12d8e4c7f1f7633b0ad6540178bf5))
* **resolver:** improve skill metadata diagnostics ([48f7ead](https://github.com/mrwogu/promptscript/commit/48f7ead32088c0c33ffee0ef8afc822111a910b3)), closes [#444](https://github.com/mrwogu/promptscript/issues/444)
* **validator:** make PS012 and PS026 traceable on imported skills ([28d2466](https://github.com/mrwogu/promptscript/commit/28d24665116b4f224957538c695915caf08f15e2))
* **validator:** require biological context for amino-acid exemption ([db09f1a](https://github.com/mrwogu/promptscript/commit/db09f1a4b38f1c2c69b823a83eefe755dc1332c1))

## [1.18.1](https://github.com/mrwogu/promptscript/compare/v1.18.0...v1.18.1) (2026-08-17)


### Bug Fixes

* **cli:** explain why compile resolved zero targets ([3187d7a](https://github.com/mrwogu/promptscript/commit/3187d7aad1a3b4380d0040afc09cd0f70fe2af60))
* **cli:** handle builds-only compile ([c2587e8](https://github.com/mrwogu/promptscript/commit/c2587e89a401300a71e20c222feba4deb57b7dfc))
* **cli:** handle builds-only configs in diff and check ([ddff98b](https://github.com/mrwogu/promptscript/commit/ddff98baec865d0bb9ce5e38d6fc3bf8a4dd2257))
* **cli:** harden builds-only workflows ([2b85f71](https://github.com/mrwogu/promptscript/commit/2b85f71c924cbd6d4546d03b3efb85eb485b5280)), closes [#440](https://github.com/mrwogu/promptscript/issues/440)
* **core:** make config targets optional for builds-only setups ([38cc4c0](https://github.com/mrwogu/promptscript/commit/38cc4c056e39e6eb86747d6269d364e2e984c207))

## [1.18.0](https://github.com/mrwogu/promptscript/compare/v1.17.1...v1.18.0) (2026-08-16)


### Features

* **cli:** add machine-readable compilation diff ([8bca9bf](https://github.com/mrwogu/promptscript/commit/8bca9bf1c96bf209761540216040f7ddc6845bff)), closes [#421](https://github.com/mrwogu/promptscript/issues/421)
* **formatters:** add Hermes Agent target support ([303b017](https://github.com/mrwogu/promptscript/commit/303b01794b00a08749dcec535c0c3355cb5d15ee))
* **playground:** surface compiler warnings ([4f8a823](https://github.com/mrwogu/promptscript/commit/4f8a8236386ab7458e6c43b14efcee9c96a68712))
* **resolver,core,cli:** trace composition provenance ([2a4bb90](https://github.com/mrwogu/promptscript/commit/2a4bb902b14aa7c121c75e2f37bdae2bedda424c)), closes [#418](https://github.com/mrwogu/promptscript/issues/418)


### Bug Fixes

* **cli,resolver:** harden race and timeout handling ([de6bf3c](https://github.com/mrwogu/promptscript/commit/de6bf3cf93ddc88b9d8ce1399323a9e504480e53))
* **cli,resolver:** harden skill transactions ([e1234ae](https://github.com/mrwogu/promptscript/commit/e1234ae4cff27757ce9b99a186e79c3f233b8fb8))
* **cli:** aggregate managed skill integrity ([505d37f](https://github.com/mrwogu/promptscript/commit/505d37fa8a1e4e24c2090416ff28e1967a20631d))
* **cli:** align text diff with merged outputs ([#437](https://github.com/mrwogu/promptscript/issues/437)) ([a2b55e1](https://github.com/mrwogu/promptscript/commit/a2b55e129cb329177fda9e99b2b5656936e10f7f))
* **cli:** bound all skills Git operations ([f54be23](https://github.com/mrwogu/promptscript/commit/f54be23d2accabd25abf814b08d09d3db9dbdb3c))
* **cli:** canonicalize aggregate integrity hashes ([e1fd1bb](https://github.com/mrwogu/promptscript/commit/e1fd1bbdeac2135380d25f9329450c047f293eb5))
* **cli:** expire stale skills add locks by age ([b63ff45](https://github.com/mrwogu/promptscript/commit/b63ff45511527434f9321dcb04fc1c16c09ae610))
* **cli:** guard skills add transaction writes ([dd0b0e8](https://github.com/mrwogu/promptscript/commit/dd0b0e8335263bb73c7578da4258f766259061d0))
* **cli:** make skills add writes atomic ([7481a01](https://github.com/mrwogu/promptscript/commit/7481a016fb28196414abe442181acb82ff1381fa))
* **cli:** prevent skills add validation hangs ([abdebbe](https://github.com/mrwogu/promptscript/commit/abdebbe6f194b40b5beaa6d458b01d4f09eb8856))
* **cli:** reset integrity after final skill removal ([65be22d](https://github.com/mrwogu/promptscript/commit/65be22d797919c19854e20f484a9ef2faa9054db))
* **cli:** use node crypto import for skill hashes ([0dffd4f](https://github.com/mrwogu/promptscript/commit/0dffd4f81a8c1a10b656e46f4d93972d5d38b510))
* **compiler,cli,resolver,formatters:** harden compilation boundaries ([f4cd9f9](https://github.com/mrwogu/promptscript/commit/f4cd9f9f4ad1f212fe995b47357754a7353fdfed))
* **compiler:** track watch dependencies across rebuilds ([54204cb](https://github.com/mrwogu/promptscript/commit/54204cbdd185eb4a96af85967fd29cbc9f90bf92)), closes [#414](https://github.com/mrwogu/promptscript/issues/414)
* **core,formatters:** map namespaced agents in nested fields ([37ecc31](https://github.com/mrwogu/promptscript/commit/37ecc31bde9214acef1796633b362333da7e505d)), closes [#420](https://github.com/mrwogu/promptscript/issues/420)
* **formatters:** harden Hermes target integration ([02704a1](https://github.com/mrwogu/promptscript/commit/02704a1661e31b14b9fef5dcafc4650a92868549))
* **formatters:** harden Hermes unsupported block warnings ([f8d4c13](https://github.com/mrwogu/promptscript/commit/f8d4c13d34fa38d951a573ca5dc92ca8af2863ef))
* **parser:** isolate parser state per parse call ([6949bed](https://github.com/mrwogu/promptscript/commit/6949bed0b64d3c3c7f467f8fcc7c7050c65501e7)), closes [#412](https://github.com/mrwogu/promptscript/issues/412)
* **resolver:** classify Git timeouts before auth ([19eae08](https://github.com/mrwogu/promptscript/commit/19eae0821075e9bf4332f0479e46847dea49fe93))
* **resolver:** derive operation mode from composed programs ([874d017](https://github.com/mrwogu/promptscript/commit/874d017d5d7df8ec702c9c7a763a0ee1ab0d0518)), closes [#415](https://github.com/mrwogu/promptscript/issues/415)
* **resolver:** import a directory that is itself a skill ([#436](https://github.com/mrwogu/promptscript/issues/436)) ([500b854](https://github.com/mrwogu/promptscript/commit/500b85418cd292b0e1e9f2e55f0fd3ad8c15071f))
* **resolver:** keep skill resources on directory imports ([#435](https://github.com/mrwogu/promptscript/issues/435)) ([69ae39d](https://github.com/mrwogu/promptscript/commit/69ae39d75deb28e357fc360c7b81f8199498806c))
* **resolver:** scope local discovery to project root ([2b361d8](https://github.com/mrwogu/promptscript/commit/2b361d8220a595d2aa3d49aa5580ead38205a7f0))
* **validator:** harden PS011 context parsing ([c5b213a](https://github.com/mrwogu/promptscript/commit/c5b213a9d6bd197bc1c82cfae6312c8db30cd1fc)), closes [#399](https://github.com/mrwogu/promptscript/issues/399)
* **validator:** harden PS011 Markdown boundaries ([8437ab1](https://github.com/mrwogu/promptscript/commit/8437ab14497a21eca92b843b964c40f6da344c82))
* **validator:** optimize PS011 list checks ([cfd6dac](https://github.com/mrwogu/promptscript/commit/cfd6dac5f8a56fe77bb54dbd2770f2d5435b415c))
* **validator:** preserve PS011 Markdown line boundaries ([7639a94](https://github.com/mrwogu/promptscript/commit/7639a94b7a26fd6b4d99e72930364da70aae600e))
* **validator:** scope PS011 exemptions to defensive lists ([13d93b6](https://github.com/mrwogu/promptscript/commit/13d93b68fc48bc7ff962fabb9c313112343442c6))

## [1.17.1](https://github.com/mrwogu/promptscript/compare/v1.17.0...v1.17.1) (2026-08-12)


### Bug Fixes

* **cli:** filter Factory skill frontmatter on init ([#395](https://github.com/mrwogu/promptscript/issues/395)) ([e360846](https://github.com/mrwogu/promptscript/commit/e360846a42820df5207673014aeabd26ef01276c))
* **cli:** secure vendor directory replacement ([26d120a](https://github.com/mrwogu/promptscript/commit/26d120ae21f3ac36cf95682e13caf90016c3fd61))
* **resolver:** allow safe Git symlinks ([1288aa2](https://github.com/mrwogu/promptscript/commit/1288aa2030bfe8a61d82c9578da43b09d56613b1))
* **validator:** refine authority injection checks ([4535804](https://github.com/mrwogu/promptscript/commit/4535804ae526aad78729deb8f4acf471d3476874))

## [1.17.0](https://github.com/mrwogu/promptscript/compare/v1.16.0...v1.17.0) (2026-08-11)


### Features

* **telemetry:** add anonymous usage reporting ([#383](https://github.com/mrwogu/promptscript/issues/383)) ([bac925a](https://github.com/mrwogu/promptscript/commit/bac925aa59d400bff69aac31122d18baa222fc28))


### Bug Fixes

* **resolver:** stream Git tree verification ([#394](https://github.com/mrwogu/promptscript/issues/394)) ([81b46fa](https://github.com/mrwogu/promptscript/commit/81b46fa41cae1e9167da0db7a04d01b4b0bbeece))

## [1.16.0](https://github.com/mrwogu/promptscript/compare/v1.15.0...v1.16.0) (2026-08-05)


### Features

* **cli:** migrate legacy Factory hooks ([#363](https://github.com/mrwogu/promptscript/issues/363)) ([d7f6333](https://github.com/mrwogu/promptscript/commit/d7f633390ec8c929df1f9586c8fcce74629bb7f2))
* **cli:** warn on legacy .factory/settings.json hooks ([492ed52](https://github.com/mrwogu/promptscript/commit/492ed52fe95c41011905978af6627d717111d0d0))
* **core:** add explicit override operations ([#368](https://github.com/mrwogu/promptscript/issues/368)) ([be41114](https://github.com/mrwogu/promptscript/commit/be411145c2d84c573e32b4cffa69df4bcab843f0)), closes [#349](https://github.com/mrwogu/promptscript/issues/349)
* **core:** add section header overrides ([#361](https://github.com/mrwogu/promptscript/issues/361)) ([73c5dea](https://github.com/mrwogu/promptscript/commit/73c5dea07856d17e326e01228479658cf85889b5))
* **core:** define canonical block shapes ([#367](https://github.com/mrwogu/promptscript/issues/367)) ([96bfff1](https://github.com/mrwogu/promptscript/commit/96bfff1a9a93bbd256cf8822e16e48f4613e4e81)), closes [#348](https://github.com/mrwogu/promptscript/issues/348)
* **core:** register the unquoted environment value feature ([dace46c](https://github.com/mrwogu/promptscript/commit/dace46c1f5877cd9d06ce6a99a8e56cf330e9f40))
* **core:** unify block syntax with canonical AST ([7d7b213](https://github.com/mrwogu/promptscript/commit/7d7b21344d70154f8ae51a645715527f08699eb2))
* **formatters:** add portable hook working directories ([95c23cc](https://github.com/mrwogu/promptscript/commit/95c23ccd45cbfd865c018b74ef08ce4d2eb3b779))
* **formatters:** add target-aware hook outputs ([b5e425e](https://github.com/mrwogu/promptscript/commit/b5e425e5be22c36cc84bffad2e2c0de3649dff34))
* **formatters:** add terminal command hook event ([#364](https://github.com/mrwogu/promptscript/issues/364)) ([a0f8a7d](https://github.com/mrwogu/promptscript/commit/a0f8a7db021fc427d0e155808b2aab2d4ea2d566))
* **formatters:** compile portable hook scripts ([0e7193b](https://github.com/mrwogu/promptscript/commit/0e7193bc73b5fc957c9949dd653ec6ee2c4de03e))
* **formatters:** complete Antigravity block coverage ([1ace68b](https://github.com/mrwogu/promptscript/commit/1ace68bff5fd88679133ce127c4d516a9bf4feed))
* **formatters:** support target hook executables ([#362](https://github.com/mrwogu/promptscript/issues/362)) ([a6349c7](https://github.com/mrwogu/promptscript/commit/a6349c7a780ce3262071bfd7a4d86a2dcb29901d))
* **parser:** accept SCP-style Git paths in imports ([e0562e8](https://github.com/mrwogu/promptscript/commit/e0562e8191f53079299e89cf7c18edcf6e22e73f))
* **parser:** accept unquoted environment variables as values ([02ac4dc](https://github.com/mrwogu/promptscript/commit/02ac4dc079e1a09c8ab1a0842dc4d9af6ffc8737))
* **parser:** highlight fenced code in the documentation lexer ([fcdfcfb](https://github.com/mrwogu/promptscript/commit/fcdfcfb7fff880708299d605ca5888c3341e3908))
* **playground:** highlight fenced code inside text blocks ([f179026](https://github.com/mrwogu/promptscript/commit/f17902685972dddb89383c0940faa5c73e5f6887))
* **playground:** refresh 1.16 examples ([#370](https://github.com/mrwogu/promptscript/issues/370)) ([5689d15](https://github.com/mrwogu/promptscript/commit/5689d15a0df9fadebf328e2990a536f040053c02))
* **resolver:** resolve SCP-style Git imports to a registry ([e656054](https://github.com/mrwogu/promptscript/commit/e6560542c9072bcf510efe630762d9ba5055895d))
* **vscode:** highlight fenced code inside text blocks ([750d955](https://github.com/mrwogu/promptscript/commit/750d955fdbe765dcca1a53b3036d7687feb282ca))


### Bug Fixes

* **browser-compiler:** contain hook script paths ([e33369d](https://github.com/mrwogu/promptscript/commit/e33369dd5ade525e9ff7a008996c878803fa30fe))
* **browser-compiler:** normalize virtual project roots ([b20eb59](https://github.com/mrwogu/promptscript/commit/b20eb598182c789896eb93d495d94e42948372d9))
* **ci:** configure TypeDoc for NodeNext ([#381](https://github.com/mrwogu/promptscript/issues/381)) ([b99a761](https://github.com/mrwogu/promptscript/commit/b99a7611d65206563fca9f65b33b082508fb7927))
* **ci:** isolate schema generator config ([#382](https://github.com/mrwogu/promptscript/issues/382)) ([c82958e](https://github.com/mrwogu/promptscript/commit/c82958ef0accdbe64dbd225746f8785f6b7a5100))
* **cli:** allow mergeable hook configs ([999cf6a](https://github.com/mrwogu/promptscript/commit/999cf6a113f587892baf826c4cc76351f8227778))
* **cli:** anchor generated-file marker detection ([8248ecf](https://github.com/mrwogu/promptscript/commit/8248ecf491cf2ae89ffe79b5695ccbd7b1ea1a55))
* **cli:** drop legacy Factory settings left empty by migration ([2695328](https://github.com/mrwogu/promptscript/commit/2695328ab4fc5ae3483e2776831b6420b19b4bff))
* **cli:** gate legacy settings hooks warning on missing hooks.json ([20115d8](https://github.com/mrwogu/promptscript/commit/20115d8d4024433ff0bec75287878e719223ce56))
* **cli:** harden hook migration and cleanup ([74060c6](https://github.com/mrwogu/promptscript/commit/74060c654a3befa17f6d80bc7753fc13f4d9f530))
* **cli:** harden TOML hook ownership parsing ([a24e3af](https://github.com/mrwogu/promptscript/commit/a24e3af96f7638fd3a24906f54de737138999623))
* **cli:** preflight ownership conflicts before writing outputs ([0aaf589](https://github.com/mrwogu/promptscript/commit/0aaf589e6eba85d807c25e37849a1a26938ed6b4))
* **cli:** prune Codex hooks written before 1.16 ([5d148b5](https://github.com/mrwogu/promptscript/commit/5d148b593eeb7ca66cdac70e03d1ff861a7be103))
* **cli:** prune managed hook directories emptied by cleanup ([a19fb54](https://github.com/mrwogu/promptscript/commit/a19fb54e78c99d3fbb5c25ab7438ca944ca11a9a))
* **cli:** report the legacy Factory settings removal ([d2df37c](https://github.com/mrwogu/promptscript/commit/d2df37c6bc55da61a7a6ceade5d47abf0d90a8bd))
* **cli:** report unreadable hook output files accurately ([c72bb0b](https://github.com/mrwogu/promptscript/commit/c72bb0be2c7903421cfe4bc6942afb46ebdde93a))
* **core:** interpolate override replacements ([7c16af9](https://github.com/mrwogu/promptscript/commit/7c16af96101cea409f65a6ca81a8a0cea55e840b))
* **core:** remove regex ReDoS and patch dependencies ([#379](https://github.com/mrwogu/promptscript/issues/379)) ([38022a0](https://github.com/mrwogu/promptscript/commit/38022a05aaf2f7cb59e8cfff60dbf4ffd6f7d679))
* **docker:** remove runtime npm vulnerabilities ([#380](https://github.com/mrwogu/promptscript/issues/380)) ([ae94044](https://github.com/mrwogu/promptscript/commit/ae94044de55100f21910e1d7be7873cec7d290cc))
* **formatters:** accept paths alias in named guards ([64f3d4b](https://github.com/mrwogu/promptscript/commit/64f3d4bc988f6c4eb70634d5a2dd0cf6d554fe45))
* **formatters:** align split standards heading shift to minimum level ([e2e894e](https://github.com/mrwogu/promptscript/commit/e2e894e226abc0a3b2faaa99dc876195d372a42c))
* **formatters:** clean stale Grok settings ([9c6a405](https://github.com/mrwogu/promptscript/commit/9c6a40599f59e634a7dc4aed035ec69008e67a1c))
* **formatters:** dedent free-form standards text in factory output ([9bf616f](https://github.com/mrwogu/promptscript/commit/9bf616fe1cfb28dd90b28edd3328351090c04670))
* **formatters:** emit command files for prompt shortcuts ([67fd0be](https://github.com/mrwogu/promptscript/commit/67fd0bef1eb79f66eb7c68e4b6ed0419795b7329))
* **formatters:** emit current Factory and GitHub hooks ([899b415](https://github.com/mrwogu/promptscript/commit/899b415f828a067bb5782c3145cb4b0c8f700acc))
* **formatters:** emit launchable MCP stdio config ([23991c0](https://github.com/mrwogu/promptscript/commit/23991c0a3b01276c8242fc723305953da1816cec))
* **formatters:** fail closed without project root ([#365](https://github.com/mrwogu/promptscript/issues/365)) ([86231a2](https://github.com/mrwogu/promptscript/commit/86231a2e1aecc564a094ea02bf57e02d1655234f))
* **formatters:** flatten Grok delegated outputs ([eba37c6](https://github.com/mrwogu/promptscript/commit/eba37c6202e84121bcebdd2f9f94e4745bf69cee))
* **formatters:** generate hook documentation ([4a0ab47](https://github.com/mrwogu/promptscript/commit/4a0ab47b107d7dc2df421e3ccef31b9aa93a56ad))
* **formatters:** keep authored identity in Cursor output ([20f99ee](https://github.com/mrwogu/promptscript/commit/20f99ee68318f19c00f3b82e9c7a7cde19ebdbb9))
* **formatters:** keep cursor hooks.json managed when hooks omitted ([24c4a42](https://github.com/mrwogu/promptscript/commit/24c4a42e83ca45d33af2f0fbbdc9d3d104c930b0))
* **formatters:** keep custom [@standards](https://github.com/standards) keys in claude and cursor ([f7659af](https://github.com/mrwogu/promptscript/commit/f7659af32cb913348e2a7fd43f7d0b3991435ed8))
* **formatters:** keep ownership marker on non-script PowerShell fallback ([e380a0f](https://github.com/mrwogu/promptscript/commit/e380a0fc3b5c0758216b15cc3755bab91d158bef))
* **formatters:** mark Zencoder path rules unsupported ([c5e78e9](https://github.com/mrwogu/promptscript/commit/c5e78e9773800f6de888e5919115c96894442f74))
* **formatters:** preserve free-form heading structure ([041683b](https://github.com/mrwogu/promptscript/commit/041683bcca012c228d5d7715c854e51c5e2f866c))
* **formatters:** render agents for Amp and Augment ([2ae80e0](https://github.com/mrwogu/promptscript/commit/2ae80e000f0c51c2fc0c45cc61b92414d2e42022))
* **formatters:** render authored context and documentation text ([6b853fa](https://github.com/mrwogu/promptscript/commit/6b853fad3191b2e3545b33e4ac0ffc3550da5676))
* **formatters:** render Claude rule files from array standards ([c51b795](https://github.com/mrwogu/promptscript/commit/c51b79515c21329dbd4fc8d0e42761108113aeeb))
* **formatters:** render context project and scalar monorepo ([08e66ed](https://github.com/mrwogu/promptscript/commit/08e66ed60c6b81b644b1dfdb61aa7869bf4cba45))
* **formatters:** render custom [@standards](https://github.com/standards) git/config/diagrams keys ([b9cd784](https://github.com/mrwogu/promptscript/commit/b9cd784fa821074e24f0ddd0bf707f60de396b03)), closes [#327](https://github.com/mrwogu/promptscript/issues/327)
* **formatters:** render free-form text [@standards](https://github.com/standards) in Factory output ([61334a2](https://github.com/mrwogu/promptscript/commit/61334a2fca026aa17a0d303c1fb570f15c169c2d))
* **formatters:** report PS4002 when cursor mode cannot emit [@hooks](https://github.com/hooks) ([cae11e2](https://github.com/mrwogu/promptscript/commit/cae11e2c4d6fb2ba0f9da3c38c78333f891d17af))
* **formatters:** skip hooks whose command filters to empty ([7529587](https://github.com/mrwogu/promptscript/commit/75295873c5520f77424e0158ce5cd571c884a8f1))
* **formatters:** stop rule and workflow files clobbering each other ([147403c](https://github.com/mrwogu/promptscript/commit/147403c2af2a8c82b34608c65a56f31000b05874))
* **parser:** accept primitive types in typed block fields ([d665df2](https://github.com/mrwogu/promptscript/commit/d665df272d353ad574d0a9b70f4ad62e38a3d272))
* **parser:** keep scoped import paths apart from their version ([2f7a15b](https://github.com/mrwogu/promptscript/commit/2f7a15b0d1014f1b6f099c4bc886ed7c36d80c79))
* **parser:** map tsx fences to a lexer every Pygments ships ([a1c283e](https://github.com/mrwogu/promptscript/commit/a1c283e40d7e1c98437bdec46ed3294d76623f82))
* **parser:** sync syntax highlighters with import paths ([4e93760](https://github.com/mrwogu/promptscript/commit/4e93760c1579ca6af4ae4d1053067563f05b6a5e))
* **playground:** keep the Monarch grammar compiling ([262795f](https://github.com/mrwogu/promptscript/commit/262795f5f4336c37b16b028aa5cb502c21708954))
* **validator:** check defaults on typed block fields ([761c019](https://github.com/mrwogu/promptscript/commit/761c019fec71e9a2d0185dfa0bb3c58b45fb625f))
* **validator:** drop redundant backslash prefix check in cwd guard ([1e62871](https://github.com/mrwogu/promptscript/commit/1e6287113600db0fb1edd98cdc6d8127cde9e802))
* **validator:** walk override replacement content ([2b1ac68](https://github.com/mrwogu/promptscript/commit/2b1ac68e1842a29c96d82b481dc007a17ea53d55))

## [1.15.0](https://github.com/mrwogu/promptscript/compare/v1.14.2...v1.15.0) (2026-07-27)


### Features

* **resolver:** support includes/excludes skill filters in [@use](https://github.com/use) ([73e3180](https://github.com/mrwogu/promptscript/commit/73e3180a1eeeeda79acc6d4a2dda859edacff003)), closes [#319](https://github.com/mrwogu/promptscript/issues/319)


### Bug Fixes

* **browser-compiler:** remove dead guard in filterSkillsBy for coverage ([885f562](https://github.com/mrwogu/promptscript/commit/885f5623d6a8d2b772e1c9d388ec816cdafa3baa))
* **cli:** never rewrite output when only the marker timestamp differs ([e032586](https://github.com/mrwogu/promptscript/commit/e032586c5b8016d74a6d06d1e592a73f4db407fa))
* **resolver:** ignore PromptScript-generated files as sources ([4fe0dab](https://github.com/mrwogu/promptscript/commit/4fe0dab7e9f6bc3b1242e0a7b4c62a649ba781df))

## [1.14.2](https://github.com/mrwogu/promptscript/compare/v1.14.1...v1.14.2) (2026-07-23)


### Bug Fixes

* **formatters:** render [@context](https://github.com/context) text as Context section ([c2b741c](https://github.com/mrwogu/promptscript/commit/c2b741ce95c43b18c856289a1e280291e7ccef78)), closes [#317](https://github.com/mrwogu/promptscript/issues/317)
* **resolver:** disable interactive git credential prompts ([b70e4eb](https://github.com/mrwogu/promptscript/commit/b70e4eba30d3b74b807860160de6adb8afbaa301)), closes [#320](https://github.com/mrwogu/promptscript/issues/320)

## [1.14.1](https://github.com/mrwogu/promptscript/compare/v1.14.0...v1.14.1) (2026-07-22)


### Bug Fixes

* **cli:** align registry command behavior ([8907061](https://github.com/mrwogu/promptscript/commit/890706129a837c0aa28ff7681c0287422e86924b))
* **cli:** align resolve diagnostics with resolver ([6b9c85b](https://github.com/mrwogu/promptscript/commit/6b9c85b517b720384486f8e22519f329fc29a365))
* **cli:** deduplicate migration candidates ([15f4cb4](https://github.com/mrwogu/promptscript/commit/15f4cb42a2b5a0b7949cffc962cb803dbcf9e3af))
* **cli:** harden health and update checks ([84e4167](https://github.com/mrwogu/promptscript/commit/84e4167a279961849fb9ae456deac08a45aa8783))
* **cli:** harden markdown skill workflows ([8352600](https://github.com/mrwogu/promptscript/commit/8352600f5cb6de3857dce7a28723aed6a3b21432))
* **cli:** harden registry pull handling ([47d63a3](https://github.com/mrwogu/promptscript/commit/47d63a3ac271c3205f7d4c06851fe61ea338e326))
* **cli:** honor init options and hook failures ([0b62983](https://github.com/mrwogu/promptscript/commit/0b62983269ddd9ef5d19a74b6dcb105d7aa985b5))
* **cli:** honor inspect project paths ([c23c4c5](https://github.com/mrwogu/promptscript/commit/c23c4c502c7226b39b71b9992a4a768074150538))
* **cli:** lock registry reference integrity ([c117778](https://github.com/mrwogu/promptscript/commit/c117778372d60e906c68897819e240130a7aefce))
* **cli:** make syntax upgrades fail safely ([9e17003](https://github.com/mrwogu/promptscript/commit/9e170037e4c783f9d311b7622c5c8a4d6719a332))
* **cli:** make vendored builds deterministic offline ([15ac0be](https://github.com/mrwogu/promptscript/commit/15ac0bec613d29c67019e4141b9c6952ba731544))
* **cli:** protect imported output files ([adde458](https://github.com/mrwogu/promptscript/commit/adde458ddb354473a535bc99fb5b4a5a1d6dbfb1))
* **cli:** repair compile paths and watch mode ([62281a0](https://github.com/mrwogu/promptscript/commit/62281a08aa4124146cfae85a90de0edd06431c2d))
* **cli:** resolve dependency updates safely ([efc2049](https://github.com/mrwogu/promptscript/commit/efc2049694c587181168f4124fe2f7d235ea335a))
* **cli:** resolve lockfile commit pins ([14c1b82](https://github.com/mrwogu/promptscript/commit/14c1b8295b722ff01587bd93e7d27110fc33424b))
* **cli:** respect configured validation entry ([2c57346](https://github.com/mrwogu/promptscript/commit/2c57346bac1512c57cc802c3f0d718fc6ff9683a))
* **cli:** support validation file arguments ([91d7fa2](https://github.com/mrwogu/promptscript/commit/91d7fa2998b12476d8b9cefaf6e8bd335eaf8e54))
* **cli:** surface hook integration failures ([8958b2b](https://github.com/mrwogu/promptscript/commit/8958b2bc955957374ac91c9a58e4c844e506e7c9))
* **cli:** validate serve port and startup ([fb04b6d](https://github.com/mrwogu/promptscript/commit/fb04b6d87a6d981591817cea4d8244df4481f195))
* **formatters:** use .gemini/skills for auto-injected skill path ([3f2bcab](https://github.com/mrwogu/promptscript/commit/3f2bcab550abd5207c318d7ec5d3e120de0d18cb)), closes [#312](https://github.com/mrwogu/promptscript/issues/312)
* **resolver:** verify vendored file modes ([b4fcf01](https://github.com/mrwogu/promptscript/commit/b4fcf01d8e0e58c4f80af06173e36bdff3f0a51a))

## [1.14.0](https://github.com/mrwogu/promptscript/compare/v1.13.2...v1.14.0) (2026-07-21)


### Features

* **cli:** compile scoped build profiles ([c2995ac](https://github.com/mrwogu/promptscript/commit/c2995ac6eefc57d2c2a6c9f4b57fcc8e26a1f046))
* **compiler:** support structured output merges ([1580b79](https://github.com/mrwogu/promptscript/commit/1580b7933d2ceb46f245438440c7318dc3e58548))
* **core:** add MCP servers and plugins ([1484260](https://github.com/mrwogu/promptscript/commit/1484260de33b100097ad75c6415c21b58255c262))
* **core:** add portable hooks and workflows ([f5f9f61](https://github.com/mrwogu/promptscript/commit/f5f9f619518ccbd455186e2fadb1d52437c2c048))
* **formatters:** add AGENTS.md and Grok targets ([0fd1d4e](https://github.com/mrwogu/promptscript/commit/0fd1d4eaadd67bf7de715da5701ae4297253bc49))
* **formatters:** add modern CLI agent targets ([79b2809](https://github.com/mrwogu/promptscript/commit/79b2809883e98c98ec072805b69c4db32941ea3d))
* **formatters:** add portable skill resources ([4d08407](https://github.com/mrwogu/promptscript/commit/4d084078841b0aa613b997052dfab57b407c55dd))
* **formatters:** add split Factory rules output ([0fa39bb](https://github.com/mrwogu/promptscript/commit/0fa39bb5d72db43d3b2783fc3a41be54c68bd4d8))
* **formatters:** emit advanced agent capabilities ([bc4e7cd](https://github.com/mrwogu/promptscript/commit/bc4e7cda955320c2b33dced2f429a417efadca13))
* **formatters:** emit agent mcpServers and harden MCP YAML ([1234254](https://github.com/mrwogu/promptscript/commit/1234254c013eabdf87d04e34778800e3a8ea709d))
* **formatters:** emit MCP and plugin outputs ([6a703e4](https://github.com/mrwogu/promptscript/commit/6a703e4dba45d6dd809e8b6bd42f80ddcf865bcc))
* **formatters:** emit native Codex agents ([c92a1c4](https://github.com/mrwogu/promptscript/commit/c92a1c4526f8287a3c7df6b032779cd3588a3fd5))
* **formatters:** guide agents to factory split-rule files from index ([1e18cbf](https://github.com/mrwogu/promptscript/commit/1e18cbfaf3f4573b8adfed8a1c99877efbee9662))
* **parser:** add regular block replacement syntax ([2b2c053](https://github.com/mrwogu/promptscript/commit/2b2c053f60ce66f6343c0acd3a8d209d17550ab6))
* **playground:** add agent platform examples ([c5e54cb](https://github.com/mrwogu/promptscript/commit/c5e54cb6a1ccb92ef739ebb47aa60cf1a7a515a4))


### Bug Fixes

* **cli:** apply Prettier post-format in diff for compile parity ([9cfac35](https://github.com/mrwogu/promptscript/commit/9cfac35f13a3c80437200edbd6f5afc2d61f04d8)), closes [#307](https://github.com/mrwogu/promptscript/issues/307)
* **cli:** fall back to in-process guarded unlink on packaged runtimes ([9723349](https://github.com/mrwogu/promptscript/commit/97233492f71133ef483c424de629369c4cdb2982))
* **cli:** make init and migrate non-destructive ([52b2182](https://github.com/mrwogu/promptscript/commit/52b218249470bc769eb491bcf8920daba96beba8))
* **compiler:** preserve agent platform resources ([cf4aa62](https://github.com/mrwogu/promptscript/commit/cf4aa6265df42dbfadb9356aeea6f237e4639003))
* **formatters:** preserve Factory standards grouping ([ea44794](https://github.com/mrwogu/promptscript/commit/ea44794b77a7ddbf3e73709f0335095fcf4c25a8))
* **formatters:** stabilize agent platform integration ([a8905bf](https://github.com/mrwogu/promptscript/commit/a8905bf61a6d7352e761a6d4c5c3c47095b11c99))
* **parser:** reject ! replace modifier combined with default value ([5154420](https://github.com/mrwogu/promptscript/commit/51544201ec1360f27718a0cb1bc3a6dedc4ef1ca))
* **parser:** sync syntax highlighters ([276d80c](https://github.com/mrwogu/promptscript/commit/276d80cf9616f0894d78d56b0c082e75ff79671d))

## [1.13.2](https://github.com/mrwogu/promptscript/compare/v1.13.1...v1.13.2) (2026-07-14)


### Bug Fixes

* **browser-compiler:** add skill composition, guard requires, sealed props, collision detection ([c8d8763](https://github.com/mrwogu/promptscript/commit/c8d87639b8e526f85a75e9cc902525f2ec1d9180))
* **browser-compiler:** interpolate params for inline [@use](https://github.com/use) in skill composition ([80887ba](https://github.com/mrwogu/promptscript/commit/80887ba850d993da75c52f0ad0850a555530dde9)), closes [#290](https://github.com/mrwogu/promptscript/issues/290)
* **cli:** guard import side-effects, use effective config, preserve target options, fix update locks, protect settings and registry dirs ([2453b98](https://github.com/mrwogu/promptscript/commit/2453b9880eaa99178d96cdea7c96e9b5b338a03c))
* **compiler:** invoke reference hash verification and fix validator config ([aebbfde](https://github.com/mrwogu/promptscript/commit/aebbfde90c22d6352550476409db01bb0e3e0a63))
* **formatters:** sanitize command names for path traversal ([ccdb3e6](https://github.com/mrwogu/promptscript/commit/ccdb3e6a98c0b978f6796af2ec0e37f62ec7fad5))
* **importer:** escape triple quotes and preserve structural markers in dedup ([8f6bbdb](https://github.com/mrwogu/promptscript/commit/8f6bbdb90acf0cbdd02c2aa5cb2dc776000c44aa))
* **parser:** consume EOF token to reject trailing garbage ([5b1dab5](https://github.com/mrwogu/promptscript/commit/5b1dab59cd3da00cb60e9d4aa27d3eff769fa891))
* **playground:** guard stale loads, sync renames, encode paths, validate formatters ([54c6f6a](https://github.com/mrwogu/promptscript/commit/54c6f6aaeec49c5156cea3a0ac3a430547f54f49))
* **resolver:** prevent path traversal in registry cache and subpaths ([eec417a](https://github.com/mrwogu/promptscript/commit/eec417a491c95297eb3f5a008674b93b77ce5e2f))
* **server:** resolve symlinks in path guard and validate WebSocket origins ([b37051b](https://github.com/mrwogu/promptscript/commit/b37051b044883d4dea696ad64949036d95bf3b1a))
* **validator:** close security bypasses in walker, obfuscated content, and policy ([a96c74b](https://github.com/mrwogu/promptscript/commit/a96c74b6b450ecd372dcc6c45171552f0107590d))

## [1.13.1](https://github.com/mrwogu/promptscript/compare/v1.13.0...v1.13.1) (2026-06-18)


### Bug Fixes

* **resolver:** report clear error when registry import path does not exist ([2a8c322](https://github.com/mrwogu/promptscript/commit/2a8c32248962dabf62bc43290315019f52712a93))
* **validator:** remove overly broad warning suppression pattern to prevent false positives in agent skills ([52cd599](https://github.com/mrwogu/promptscript/commit/52cd599a51c2c74daa784c176289a01691f870d6))

## [1.13.0](https://github.com/mrwogu/promptscript/compare/v1.12.1...v1.13.0) (2026-05-31)


### Features

* **cli,resolver:** validate SKILL.md frontmatter on skills add/update ([843020b](https://github.com/mrwogu/promptscript/commit/843020b572242bb581ae28a090fbcd0f8e827e21))
* **cli:** post-format markdown outputs through project Prettier ([43f05c8](https://github.com/mrwogu/promptscript/commit/43f05c851b55a3e68ecf92273fe4318aa47659b1))


### Bug Fixes

* **formatters,compiler:** filter Factory frontmatter on injected PromptScript skill ([#273](https://github.com/mrwogu/promptscript/issues/273)) ([14740d0](https://github.com/mrwogu/promptscript/commit/14740d09704347b129cfeb0dee6bb38a3e28377c))

## [1.12.1](https://github.com/mrwogu/promptscript/compare/v1.12.0...v1.12.1) (2026-05-26)


### Bug Fixes

* **cli:** update SKILL.md with features since v1.11.1 ([0387200](https://github.com/mrwogu/promptscript/commit/038720008f829f7270bcf76253dff87d90c33cd7))
* **formatters:** filter unsupported frontmatter fields in Factory skill output ([#270](https://github.com/mrwogu/promptscript/issues/270)) ([141e76e](https://github.com/mrwogu/promptscript/commit/141e76e35d4497a1382f71c87b07fa8a049c61cb))

## [1.12.0](https://github.com/mrwogu/promptscript/compare/v1.11.1...v1.12.0) (2026-05-21)


### Features

* **cli:** add named build profiles ([e31840d](https://github.com/mrwogu/promptscript/commit/e31840df2d04da1513303587f236299ba17cec4c))
* **cli:** install hooks during prs init by default ([0b9bf9f](https://github.com/mrwogu/promptscript/commit/0b9bf9fa6803e92570c6e329e4c8fbaba780d838))
* **parser,resolver,formatters:** [@use](https://github.com/use) ... into &lt;path&gt; for skill output dirs ([953667a](https://github.com/mrwogu/promptscript/commit/953667ad33a4ba584d4a07acfcdbeb1ee0200e03))
* **resolver,cli:** add fallbackUrl for HTTPS↔SSH registry clone retry ([beb30da](https://github.com/mrwogu/promptscript/commit/beb30da0c2a9a99621d0af103b85e142b6381db7))


### Bug Fixes

* **cli:** drop polynomial regex when stripping trailing slashes ([464a72e](https://github.com/mrwogu/promptscript/commit/464a72ecff8c4dc241f65909de0ed1a6b9796a34))
* **cli:** normalize skill source URLs before validation ([e0765bc](https://github.com/mrwogu/promptscript/commit/e0765bc8c59679533d0e2ba47c4ecbfe079ba2cd))
* **cli:** reject GitHub web URLs with tree/&lt;ref&gt; or blob/&lt;ref&gt; segments ([eb8fbfc](https://github.com/mrwogu/promptscript/commit/eb8fbfc7a529eeadc58666e1d3d11b352f1b691f))
* **cli:** remove PROMPTSCRIPT_REGISTRY_GIT_FALLBACK_URL env var ([ad1c066](https://github.com/mrwogu/promptscript/commit/ad1c0668d0ec88020c23033b078c956a95d67f97))
* **cli:** resolve real HEAD commit on prs skills update ([0d8daf2](https://github.com/mrwogu/promptscript/commit/0d8daf2cdd4fc24723eca7ae14bdde758c97163f))
* **resolver:** load references and skill resources for registry imports ([12160ff](https://github.com/mrwogu/promptscript/commit/12160ffd23ee8a2a6f9714cbaa32071d9cc35524))
* **resolver:** support root-level registry imports with nested skill layouts ([9390948](https://github.com/mrwogu/promptscript/commit/939094845ec50e0991501e57356151b6394c58b7))
* **resolver:** use &gt;= in isStale TTL check to prevent same-ms flaky test ([01a4e22](https://github.com/mrwogu/promptscript/commit/01a4e220ce06f247d87cedcc7230e595fa283a23))

## [1.11.1](https://github.com/mrwogu/promptscript/compare/v1.11.0...v1.11.1) (2026-04-07)


### Bug Fixes

* **resolver:** apply aliased [@extend](https://github.com/extend) to surviving merged block ([#230](https://github.com/mrwogu/promptscript/issues/230)) ([7700900](https://github.com/mrwogu/promptscript/commit/7700900afae16768c1814512e3080180e89b455d))

## [1.11.0](https://github.com/mrwogu/promptscript/compare/v1.10.0...v1.11.0) (2026-04-07)


### Features

* **cli:** overlay-aware skill suggestions in prs init ([#215](https://github.com/mrwogu/promptscript/issues/215)) ([5c4f4d6](https://github.com/mrwogu/promptscript/commit/5c4f4d67c46b5cf76b55f8d49e4fa646a61cd1b2))
* **cli:** prs inspect --layers for debugging skill composition ([#213](https://github.com/mrwogu/promptscript/issues/213)) ([71ff860](https://github.com/mrwogu/promptscript/commit/71ff8608f16efef22f10403401cc897d36902b9a))
* **playground:** add overlay/sealed gallery examples and compile test ([2cf09bb](https://github.com/mrwogu/promptscript/commit/2cf09bb63d8eab34bb08d0ac3f18049de546c991))
* **playground:** add skill composition example to gallery ([09cde5b](https://github.com/mrwogu/promptscript/commit/09cde5b12d97204df133ae59efa3936c75a4c024))
* **resolver:** integrity hashes in lockfile for registry references ([#225](https://github.com/mrwogu/promptscript/issues/225)) ([5ef239b](https://github.com/mrwogu/promptscript/commit/5ef239b680470ef0128c2cb75656cd084e119ebb))
* **resolver:** reference negation syntax for skill extensions ([#211](https://github.com/mrwogu/promptscript/issues/211)) ([ab8f33d](https://github.com/mrwogu/promptscript/commit/ab8f33d3786a1d0b7d564d04e7d8b0dd99b1c4f9))
* **resolver:** sealed property to prevent content override by higher layers ([#212](https://github.com/mrwogu/promptscript/issues/212)) ([b709f48](https://github.com/mrwogu/promptscript/commit/b709f484fbd8bd15fecc9498487033b3bec76092))
* **resolver:** semantic base/overlay validation warnings ([#227](https://github.com/mrwogu/promptscript/issues/227)) ([302e271](https://github.com/mrwogu/promptscript/commit/302e271222b45ff12105266f5eac5694dace385e))
* skill composition — import sub-skills within a skill ([#200](https://github.com/mrwogu/promptscript/issues/200)) ([#201](https://github.com/mrwogu/promptscript/issues/201)) ([4dc6bf2](https://github.com/mrwogu/promptscript/commit/4dc6bf2c1d493e95e5ead14b5ad32140d329b8a2))
* **validator:** policy engine for extension compliance validation ([#222](https://github.com/mrwogu/promptscript/issues/222)) ([b175f60](https://github.com/mrwogu/promptscript/commit/b175f60bf1ae2430fba8d0188e61068c1e674957))


### Bug Fixes

* **browser-compiler:** apply only/exclude reserved params on [@use](https://github.com/use) imports ([d7388f4](https://github.com/mrwogu/promptscript/commit/d7388f4d2211682c81c4272e465422ae9a85fc6e))
* **cli:** wire up skill suggestions in prs init ([#216](https://github.com/mrwogu/promptscript/issues/216)) ([eeef0d4](https://github.com/mrwogu/promptscript/commit/eeef0d44c471f998676d48958e0cfefc10032de1))
* **docs:** skip unsupported syntax in docs validator ([#220](https://github.com/mrwogu/promptscript/issues/220)) ([5827c38](https://github.com/mrwogu/promptscript/commit/5827c3814ae39ef396bf65569ee938657d7f1a30))
* **resolver:** cross-platform path traversal check for relative [@use](https://github.com/use) ([#224](https://github.com/mrwogu/promptscript/issues/224)) ([0f06f8c](https://github.com/mrwogu/promptscript/commit/0f06f8c909c6f4c6d880f121017940a4b23a4132))

## [1.10.0](https://github.com/mrwogu/promptscript/compare/v1.9.0...v1.10.0) (2026-03-30)


### Features

* add [@examples](https://github.com/examples) block and [@requires](https://github.com/requires) guard dependencies ([#186](https://github.com/mrwogu/promptscript/issues/186)) ([df1b1e1](https://github.com/mrwogu/promptscript/commit/df1b1e1bb3d2a2238581e7f81d649b5daec17a83))
* skill overlay/extends - references property and skill-aware [@extend](https://github.com/extend) ([#198](https://github.com/mrwogu/promptscript/issues/198)) ([67d9a5f](https://github.com/mrwogu/promptscript/commit/67d9a5fc87e09c870bfbe2d0cd54488d958863f9))


### Bug Fixes

* **cli:** prs lock discovers [@use](https://github.com/use) github.com imports from .prs files ([#185](https://github.com/mrwogu/promptscript/issues/185)) ([b0303df](https://github.com/mrwogu/promptscript/commit/b0303df63db516061d7833769a91d449acff1166))

## [1.9.0](https://github.com/mrwogu/promptscript/compare/v1.8.3...v1.9.0) (2026-03-27)


### Features

* **resolver:** add extractReservedParams and filterBlocks for [@use](https://github.com/use) filtering ([1c2dfaf](https://github.com/mrwogu/promptscript/commit/1c2dfaf8770cda3a9a2dfb00960e103e89086892))
* **resolver:** integrate block filtering into [@use](https://github.com/use) resolution pipeline ([08a84ee](https://github.com/mrwogu/promptscript/commit/08a84ee3e7a2fd69e9567b85ade84d0d2d528c39))
* **validator:** add PS021 use-block-filter validation rule ([97dd8ea](https://github.com/mrwogu/promptscript/commit/97dd8eae739c597cdc1aa44b857da99f31824071))
* **vscode:** add VS Code extension with syntax highlighting ([#184](https://github.com/mrwogu/promptscript/issues/184)) ([1f09f48](https://github.com/mrwogu/promptscript/commit/1f09f48936d6967f85b55c2ca109b2106b1fcf39))


### Bug Fixes

* **cli:** respect --force flag for unchanged files during compilation ([#180](https://github.com/mrwogu/promptscript/issues/180)) ([6cab45b](https://github.com/mrwogu/promptscript/commit/6cab45b8a98c4feb553fbd08a62f28124b3e1d2c))
* **docs:** add missing block keywords to Pygments lexer ([4074d0a](https://github.com/mrwogu/promptscript/commit/4074d0abef1d37d45cb258dec3befcb160606a33))
* **resolver:** skip SKILL.md in command auto-discovery to prevent phantom /SKILL shortcut ([9da9a0a](https://github.com/mrwogu/promptscript/commit/9da9a0a4f93d0cfa144b85ad05942f0a475a2de0))
* **vscode:** publish extension only on release tags and resolve name collision ([a9d623a](https://github.com/mrwogu/promptscript/commit/a9d623a7bdeca569f60ff8179ee5d8cd8c0d0f06))

## [1.8.3](https://github.com/mrwogu/promptscript/compare/v1.8.2...v1.8.3) (2026-03-26)


### Bug Fixes

* **compiler:** use relative paths in generated file markers ([#178](https://github.com/mrwogu/promptscript/issues/178)) ([8fdeaea](https://github.com/mrwogu/promptscript/commit/8fdeaea35630c44410b448708df6e69662e9da5a))

## [1.8.2](https://github.com/mrwogu/promptscript/compare/v1.8.1...v1.8.2) (2026-03-26)


### Bug Fixes

* **validator:** accept domain-based registry paths in PS006 ([0a76a37](https://github.com/mrwogu/promptscript/commit/0a76a373059eea654d1cd3052c3c2cb82f37d490))

## [1.8.1](https://github.com/mrwogu/promptscript/compare/v1.8.0...v1.8.1) (2026-03-26)


### Bug Fixes

* **cli:** validate remote repo before writing lockfile in skills add ([c9aa94d](https://github.com/mrwogu/promptscript/commit/c9aa94d94b713db4162c4586819ed0c3b67fa6a1))
* **formatters:** pass-through raw frontmatter from source SKILL.md ([5b37394](https://github.com/mrwogu/promptscript/commit/5b3739424e9473a913e6a7e1c6a9d191cf437780))
* **resolver:** add validateRemoteAccess for pre-clone repo validation ([c162c83](https://github.com/mrwogu/promptscript/commit/c162c8345c0dc853a3c2da9ee9e0540fc0ffb8bd))
* **resolver:** capture raw frontmatter in parseSkillMd ([23401a6](https://github.com/mrwogu/promptscript/commit/23401a6418cb5709aac2ccd7155650d7d2ba45f4))
* **resolver:** pipe raw frontmatter through resolveNativeSkills ([ac79f69](https://github.com/mrwogu/promptscript/commit/ac79f6902685710b148f987dc28de6b7bb1682fd))
* **resolver:** recognize root-level SKILL.md in directory discovery ([632a048](https://github.com/mrwogu/promptscript/commit/632a0483c02920c11d2cb78f65fbe8132aad19ab))

## [1.8.0](https://github.com/mrwogu/promptscript/compare/v1.7.1...v1.8.0) (2026-03-26)


### Features

* support markdown file imports via [@use](https://github.com/use) directive ([#171](https://github.com/mrwogu/promptscript/issues/171)) ([64211ea](https://github.com/mrwogu/promptscript/commit/64211ead56d1dcc1a01aa4a876b14fedf272508c))

## [1.7.1](https://github.com/mrwogu/promptscript/compare/v1.7.0...v1.7.1) (2026-03-25)


### Bug Fixes

* **cli:** add yaml to ignoredDependencies in eslint config ([52512b8](https://github.com/mrwogu/promptscript/commit/52512b8a214df78b8f996cbbe2d4c01137df7866))
* **formatters:** preserve argument-hint in skill SKILL.md frontmatter ([2313aaf](https://github.com/mrwogu/promptscript/commit/2313aaf72f478e70b0585b2165794a006951e217))

## [1.7.0](https://github.com/mrwogu/promptscript/compare/v1.6.1...v1.7.0) (2026-03-25)


### Features

* **core:** add guardsAsSkills and guardsSkillsListing to TargetConfig ([f0099fb](https://github.com/mrwogu/promptscript/commit/f0099fb065a97a2d77fa579df2a4613c721bcb88))
* **formatters:** add [@guards](https://github.com/guards) named entries support to Cursor formatter ([a1d4901](https://github.com/mrwogu/promptscript/commit/a1d49018479627f666a01016457e0ef0e2be37d8))
* **formatters:** generate Factory skills from [@guards](https://github.com/guards) named entries ([f7972d1](https://github.com/mrwogu/promptscript/commit/f7972d10472ff8027cdb645f98e7671605495ea0))
* **importer:** import instruction files with applyTo as [@guards](https://github.com/guards) entries ([acacc41](https://github.com/mrwogu/promptscript/commit/acacc41a81b4210385f6bef92f56d1f578b6863f))
* **resolver:** recursive skill discovery in .promptscript/skills/ ([#162](https://github.com/mrwogu/promptscript/issues/162)) ([63c2e9f](https://github.com/mrwogu/promptscript/commit/63c2e9f38901a2a6e94288d18db4431a82fcbc94))


### Bug Fixes

* **formatters:** replace glob heuristic with standards-driven categorization ([#168](https://github.com/mrwogu/promptscript/issues/168)) ([939c4c6](https://github.com/mrwogu/promptscript/commit/939c4c6866617234c007356a23c3193cd702a455))
* **validator:** skip fenced code blocks in PS011 authority injection check ([0f03a62](https://github.com/mrwogu/promptscript/commit/0f03a62d81df72043c506f6bc835833f0447929f))

## [1.6.1](https://github.com/mrwogu/promptscript/compare/v1.6.0...v1.6.1) (2026-03-25)


### Bug Fixes

* **cli:** use portable prs path in hooks and detect missing stdin ([#160](https://github.com/mrwogu/promptscript/issues/160)) ([d0b7d4e](https://github.com/mrwogu/promptscript/commit/d0b7d4e03826cb69623afdaac3be03d538c3e6a7))

## [1.6.0](https://github.com/mrwogu/promptscript/compare/v1.5.1...v1.6.0) (2026-03-24)


### Features

* **cli:** add auto-compilation hooks for AI tools ([#158](https://github.com/mrwogu/promptscript/issues/158)) ([d5c5eb0](https://github.com/mrwogu/promptscript/commit/d5c5eb072ca5c9a9890eee67f6326a240f986dbe))

## [1.5.1](https://github.com/mrwogu/promptscript/compare/v1.5.0...v1.5.1) (2026-03-24)


### Bug Fixes

* **compiler:** suppress spurious PS4001 warning for same-formatter skill collision ([28062ce](https://github.com/mrwogu/promptscript/commit/28062ce32733cdf4fc0c25a7bfcc0dbb7247c28a))

## [1.5.0](https://github.com/mrwogu/promptscript/compare/v1.4.7...v1.5.0) (2026-03-23)


### Features

* **cli:** compiler safety and output conflict detection ([145735a](https://github.com/mrwogu/promptscript/commit/145735aebd3dafd2a69618a0f30e0e1550fdadea))
* **cli:** intelligent prs init with inline migration flow ([#147](https://github.com/mrwogu/promptscript/issues/147)) ([30ce56d](https://github.com/mrwogu/promptscript/commit/30ce56da9401dfbfc00d635756e7e141f33b2a9f))
* **core:** native registry resolver with Go-style imports and auto-discovery ([#153](https://github.com/mrwogu/promptscript/issues/153)) ([dab580e](https://github.com/mrwogu/promptscript/commit/dab580e4d4bb3cd9791c1122f6318703a9a5cbc2))
* **resolver:** auto-discover agent files from local and universal directories ([2af1b8e](https://github.com/mrwogu/promptscript/commit/2af1b8edcb098292a14703b0a8d4378b0c10b182))
* **resolver:** auto-discover agent files from local and universal directories ([8debcda](https://github.com/mrwogu/promptscript/commit/8debcdae2bd46df226397880419de4f15534e54f))
* syntax version validation, upgrade command, and unknown block detection ([#146](https://github.com/mrwogu/promptscript/issues/146)) ([a0cfd99](https://github.com/mrwogu/promptscript/commit/a0cfd9962b7ff626add4c3cf06d42be54dbc354d))


### Bug Fixes

* **cli:** address review feedback for compiler safety ([10871ce](https://github.com/mrwogu/promptscript/commit/10871ce440f22e405e216615103ef64ff68b9ac4))
* **formatters:** serialize agent tools as YAML inline array in Claude formatter ([a1e4616](https://github.com/mrwogu/promptscript/commit/a1e46168edcf72beff99b69b6ceefe2e58277f28))
* **resolver:** address review feedback for agent discovery ([cfbc222](https://github.com/mrwogu/promptscript/commit/cfbc222e9af7a82838226c23d51cf918fefb5c73))

## [1.4.7](https://github.com/mrwogu/promptscript/compare/v1.4.6...v1.4.7) (2026-03-20)


### Bug Fixes

* **cli:** export importCommand from main index.ts ([b24399b](https://github.com/mrwogu/promptscript/commit/b24399b430d7918ac939615fee0132b9fb37f727))
* **formatters:** fix type assertion in registerFormatter for overload resolution ([5ebbba7](https://github.com/mrwogu/promptscript/commit/5ebbba72687d3cfee37b4e05b5783efb3764278e))

## [1.4.6](https://github.com/mrwogu/promptscript/compare/v1.4.5...v1.4.6) (2026-03-20)


### Bug Fixes

* **formatters:** add knowledgeContent to GitHub, fix Antigravity restrictions + tech stack fallback ([a5341c0](https://github.com/mrwogu/promptscript/commit/a5341c0bd9ea44cc90750f4bba9d2033e8480990))
* **formatters:** add missing knowledgeContent to Cursor and Antigravity formatters ([654094f](https://github.com/mrwogu/promptscript/commit/654094fae9d8d9c876dec046dbfc9224d9ce295f))
* **formatters:** render [@knowledge](https://github.com/knowledge) content in Claude formatter output ([ac53ff1](https://github.com/mrwogu/promptscript/commit/ac53ff137a0124f9e842348d26227fc50f312c8c))

## [1.4.5](https://github.com/mrwogu/promptscript/compare/v1.4.4...v1.4.5) (2026-03-19)


### Bug Fixes

* **compiler:** use YAML marker in frontmatter for Factory AI compatibility ([#138](https://github.com/mrwogu/promptscript/issues/138)) ([3f76ac4](https://github.com/mrwogu/promptscript/commit/3f76ac4eed8086a61e58b690debdad91fe079930))
* **importer,cli:** classify preamble as [@identity](https://github.com/identity) and add entry to init config ([#139](https://github.com/mrwogu/promptscript/issues/139)) ([f414bf3](https://github.com/mrwogu/promptscript/commit/f414bf3d9c22554e9c0ca5e63179300fbe4c1198))

## [1.4.4](https://github.com/mrwogu/promptscript/compare/v1.4.3...v1.4.4) (2026-03-19)


### Bug Fixes

* **validator:** PS011 false positive on "follow exactly" without "instructions" ([f118bc3](https://github.com/mrwogu/promptscript/commit/f118bc33baa1b3c2e345438d2489184ed4e91c3f))

## [1.4.3](https://github.com/mrwogu/promptscript/compare/v1.4.2...v1.4.3) (2026-03-18)


### Bug Fixes

* **validator,playground:** PS011 false positive on bare Override and playground reconnect loop ([26bd838](https://github.com/mrwogu/promptscript/commit/26bd838116a906338bbbbf402d2a7ab793f32a9d))

## [1.4.2](https://github.com/mrwogu/promptscript/compare/v1.4.1...v1.4.2) (2026-03-18)


### Bug Fixes

* **cli:** bundle @promptscript/server into CLI for global install ([99e2454](https://github.com/mrwogu/promptscript/commit/99e24542af9812d97b71887f2c1c03f59a33e098))

## [1.4.1](https://github.com/mrwogu/promptscript/compare/v1.4.0...v1.4.1) (2026-03-18)


### Bug Fixes

* **ci:** prevent docs deploy race by combining tag and dev deploys ([ec568af](https://github.com/mrwogu/promptscript/commit/ec568af031c6ced627ce34ae9d00751e7d121a34))
* **cli:** increase marker scan window for SKILL.md detection ([8409dd6](https://github.com/mrwogu/promptscript/commit/8409dd650483a27dc21e3e5ad47eda86157340b2))

## [1.4.0](https://github.com/mrwogu/promptscript/compare/v1.3.1...v1.4.0) (2026-03-18)


### Features

* add prs import command for reverse-parsing AI instructions ([#113](https://github.com/mrwogu/promptscript/issues/113)) ([fae14fd](https://github.com/mrwogu/promptscript/commit/fae14fdd9a5915ac55f97bea7a5c72bde5471f13))
* auto-inject PromptScript SKILL.md during compilation ([#103](https://github.com/mrwogu/promptscript/issues/103)) ([6350741](https://github.com/mrwogu/promptscript/commit/6350741f0b9d40b2d3656688d98ad64c4655c840))
* **docs:** add scrolling agent ticker to homepage hero ([#127](https://github.com/mrwogu/promptscript/issues/127)) ([d4c3361](https://github.com/mrwogu/promptscript/commit/d4c336180ed940d4c3a50852f02237957fb4d63c))
* **formatters:** 37-platform AI agent compatibility ([#124](https://github.com/mrwogu/promptscript/issues/124)) ([97d3870](https://github.com/mrwogu/promptscript/commit/97d3870f7ceded9fb146d18d2dbeea020a28f0f6))
* **formatters:** add git scope field to all formatters ([8788026](https://github.com/mrwogu/promptscript/commit/878802614508d426d80c0969821d4039e60ec84f))
* **formatters:** add llms.txt generation and formatter documentation pages ([#125](https://github.com/mrwogu/promptscript/issues/125)) ([667f4c9](https://github.com/mrwogu/promptscript/commit/667f4c91ecb3a6031c9b24937f8db098cf3c651e))
* **formatters:** change default version from simple to full ([#111](https://github.com/mrwogu/promptscript/issues/111)) ([57b98e7](https://github.com/mrwogu/promptscript/commit/57b98e7faf89c9ca7c85e44a2372a63b3b059c07))
* parameterized skills with template interpolation ([#114](https://github.com/mrwogu/promptscript/issues/114)) ([cf8bb4c](https://github.com/mrwogu/promptscript/commit/cf8bb4c29d11655cb612a1258c8dba43591d0b5c))
* self-hosted playground via prs serve command ([#108](https://github.com/mrwogu/promptscript/issues/108)) ([396e5ab](https://github.com/mrwogu/promptscript/commit/396e5ab17b47bce67343aad37a5a423587cf2184))
* skill folders with shared resources and skill contracts ([#117](https://github.com/mrwogu/promptscript/issues/117)) ([12a30ac](https://github.com/mrwogu/promptscript/commit/12a30ac8fe065f90dab4f414e74ce10e39a1baa3))


### Bug Fixes

* **ci:** add include-component-in-tag to prevent tag mismatch ([0020c63](https://github.com/mrwogu/promptscript/commit/0020c639aca3b238a02e959b1a223ca00726864e))
* **ci:** copy llms.txt from build output instead of deleted source file ([e1c3c4a](https://github.com/mrwogu/promptscript/commit/e1c3c4a8df9703b002075a4c6656e7af6e3806e7))
* **cli:** sanitize registry init directory names and detect empty CWD ([#126](https://github.com/mrwogu/promptscript/issues/126)) ([a78c8a8](https://github.com/mrwogu/promptscript/commit/a78c8a838e5857a9247f38f6bf0d0d6695338844))
* **cli:** show all supported targets in prs init ([#112](https://github.com/mrwogu/promptscript/issues/112)) ([620097c](https://github.com/mrwogu/promptscript/commit/620097ce698946dc17fd26c2a6f8a92d111be33d))
* **docker:** add missing importer package to Dockerfile workspace setup ([43cc4ca](https://github.com/mrwogu/promptscript/commit/43cc4ca06567691e7048201c30354afe311fbe74))

## [Unreleased]

## [1.3.1](https://github.com/mrwogu/promptscript/compare/v1.3.0...v1.3.1) (2026-03-13)


### Bug Fixes

* init config schema, migrate flow, and skill consolidation ([#100](https://github.com/mrwogu/promptscript/issues/100)) ([af6fb5f](https://github.com/mrwogu/promptscript/commit/af6fb5f2deb8984ba6545a68c6398a20b1d8ab85))

## [1.3.0](https://github.com/mrwogu/promptscript/compare/v1.2.0...v1.3.0) (2026-03-11)


### Features

* **formatters:** add mixed models support per agent/droid ([939f75a](https://github.com/mrwogu/promptscript/commit/939f75ac4d8beb2e823007826c2e266ab5c7380b))

## [1.2.0](https://github.com/mrwogu/promptscript/compare/v1.1.0...v1.2.0) (2026-03-11)


### Features

* **formatters:** add Factory AI droids support (.factory/droids/) ([#94](https://github.com/mrwogu/promptscript/issues/94)) ([e7f9292](https://github.com/mrwogu/promptscript/commit/e7f929273254738b2de5334f26136c8374aedc7b))


### Bug Fixes

* **cli:** handle skill resource files without PromptScript markers ([#92](https://github.com/mrwogu/promptscript/issues/92)) ([3153498](https://github.com/mrwogu/promptscript/commit/315349865335cc1013b5c60d5c418885bf6467f8))

## [1.1.0](https://github.com/mrwogu/promptscript/compare/v1.0.0...v1.1.0) (2026-03-11)


### Features

* add Factory AI, OpenCode, and Gemini CLI compilation targets ([9c206af](https://github.com/mrwogu/promptscript/commit/9c206af40fe35412b948b1a32d9fec8b309e3c91))
* add root SKILL.md as canonical source with sync pipeline ([#75](https://github.com/mrwogu/promptscript/issues/75)) ([cc76023](https://github.com/mrwogu/promptscript/commit/cc76023eaea92318303081dcd439ae3185b1bbe0))
* **cli:** enterprise registry redesign ([#74](https://github.com/mrwogu/promptscript/issues/74)) ([a1ce2ca](https://github.com/mrwogu/promptscript/commit/a1ce2cad2a80d902e380907dd5b1c474952f8b6f))
* new formatters ([#78](https://github.com/mrwogu/promptscript/issues/78)) ([b30585a](https://github.com/mrwogu/promptscript/commit/b30585ae483a3c02b690ab8755ccd44f9cf355a7))


### Bug Fixes

* **cli:** include skills in build assets and update CI smoke tests ([62d8d0b](https://github.com/mrwogu/promptscript/commit/62d8d0bbc86f02ad11424110fb7bf2215dd80299))

## [1.0.0](https://github.com/mrwogu/promptscript/compare/v1.0.0-rc.3...v1.0.0) (2026-03-06)


### chore

* prepare release ([d751e4b](https://github.com/mrwogu/promptscript/commit/d751e4bd7bc82d834766980bb0eba71dfd7bf92f))

## [1.0.0-rc.3](https://github.com/mrwogu/promptscript/compare/v1.0.0-rc.2...v1.0.0-rc.3) (2026-02-03)


### chore

* prepare rc release ([5a6a707](https://github.com/mrwogu/promptscript/commit/5a6a707b2d30735729f6cb7a64e97722cb66e05d))


### Features

* **validator:** add security rules for supply chain injection detection ([5802a2f](https://github.com/mrwogu/promptscript/commit/5802a2f7d258fd6577d30d76d9ae1d1ce31ef123))

## [1.0.0-rc.2](https://github.com/mrwogu/promptscript/compare/v1.0.0-rc.1...v1.0.0-rc.2) (2026-02-01)


### chore

* prepare rc release ([87b9a04](https://github.com/mrwogu/promptscript/commit/87b9a0494e2c220c0c9cc226fc751c09613494ea))

## [1.0.0-rc.1](https://github.com/mrwogu/promptscript/compare/v1.0.0-alpha.10...v1.0.0-rc.1) (2026-02-01)


### chore

* prepare rc release ([756f820](https://github.com/mrwogu/promptscript/commit/756f82096a2a511e6a88aa3b45a56c92c3fab68c))

## [1.0.0-alpha.10](https://github.com/mrwogu/promptscript/compare/v1.0.0-alpha.9...v1.0.0-alpha.10) (2026-01-31)


### chore

* prepare alpha release ([c6595b6](https://github.com/mrwogu/promptscript/commit/c6595b6fd639f93f0093c503e8468fbbbf057cf9))

## [1.0.0-alpha.9](https://github.com/mrwogu/promptscript/compare/v1.0.0-alpha.8...v1.0.0-alpha.9) (2026-01-30)


### chore

* prepare alpha release ([ce96d95](https://github.com/mrwogu/promptscript/commit/ce96d954ae0a015689dda443effc7e80ce80dec5))


### Features

* **docs:** add interactive terminal demos to homepage and getting started ([b2f781b](https://github.com/mrwogu/promptscript/commit/b2f781b45d57862026e5c8ab8cb4525ccacbbd15))


### Bug Fixes

* **cli:** correct version detection in bundled package ([28c15a2](https://github.com/mrwogu/promptscript/commit/28c15a2622c92e99051854868a45825cbedf80cc))
* **cli:** use universal migration hint instead of Claude Code specific ([ff2e731](https://github.com/mrwogu/promptscript/commit/ff2e731371840b95ed2378755ff431399903c3c2))

## [1.0.0-alpha.8](https://github.com/mrwogu/promptscript/compare/v1.0.0-alpha.7...v1.0.0-alpha.8) (2026-01-30)


### chore

* prepare alpha release ([7b1fe19](https://github.com/mrwogu/promptscript/commit/7b1fe197b1ddc9b0fec87c407f557fbaa67113fd))

## [1.0.0-alpha.7](https://github.com/mrwogu/promptscript/compare/v1.0.0-alpha.6...v1.0.0-alpha.7) (2026-01-28)


### chore

* prepare alpha release ([9f2f1ed](https://github.com/mrwogu/promptscript/commit/9f2f1ed61923048312206118ff1e0a10679f9899))


### Features

* **cli:** add registry manifest support for init command ([790ae31](https://github.com/mrwogu/promptscript/commit/790ae312bfef2cb80a74feb6ccbb334f15a3985b))

## [1.0.0-alpha.6](https://github.com/mrwogu/promptscript/compare/v1.0.0-alpha.5...v1.0.0-alpha.6) (2026-01-28)


### chore

* prepare alpha release ([970c1c8](https://github.com/mrwogu/promptscript/commit/970c1c8c6bc2ebdc4a508314ce7c9c38ddc10a6d))


### Features

* **cli:** add --migrate flag to init command for AI-assisted migration ([3e567c6](https://github.com/mrwogu/promptscript/commit/3e567c606ddff779b841f76615a2aac93e35dec3))


### Bug Fixes

* **cli:** skip writing unchanged files during compilation ([8542512](https://github.com/mrwogu/promptscript/commit/854251214d927dd5f5dea0aea04a65e0f96819a2))

## [1.0.0-alpha.5](https://github.com/mrwogu/promptscript/compare/v1.0.0-alpha.4...v1.0.0-alpha.5) (2026-01-27)


### chore

* prepare alpha release ([54696c9](https://github.com/mrwogu/promptscript/commit/54696c93e27cf9fc2f09dd730b09e568d0dc425e))


### Features

* **cli:** add AI-assisted migration skill and CLI integration ([53e9cca](https://github.com/mrwogu/promptscript/commit/53e9cca8669a30e787cbc2aa7679bb63f7896fce))
* **cli:** add verbose and debug logging throughout compilation pipeline ([36bd63a](https://github.com/mrwogu/promptscript/commit/36bd63a2fa1dde1acbfd0794bb174f645ef71335))


### Bug Fixes

* **cli:** add migrationCandidates to test mocks ([d8fe117](https://github.com/mrwogu/promptscript/commit/d8fe117ff5523bb5b1c15996e00d8c24548c7b8f))
* **cli:** extend marker detection from 10 to 20 lines ([229e9bc](https://github.com/mrwogu/promptscript/commit/229e9bc5bf4d0441c9674e6483a5125347b6f0b8))

## [1.0.0-alpha.4](https://github.com/mrwogu/promptscript/compare/v1.0.0-alpha.3...v1.0.0-alpha.4) (2026-01-27)


### ⚠ BREAKING CHANGES

* **compiler:** Generated files now have compact marker instead of verbose header. Existing files with legacy marker still recognized.

### chore

* prepare alpha release ([8c3a428](https://github.com/mrwogu/promptscript/commit/8c3a428856bc088fb27a4fdd6a16185fe5e63589))


### Features

* **compiler:** add compact PromptScript marker to all outputs ([6d74480](https://github.com/mrwogu/promptscript/commit/6d744800a4ab38030b6c23b2ab949c79977ab12e))

## [1.0.0-alpha.3](https://github.com/mrwogu/promptscript/compare/v1.0.0-alpha.2...v1.0.0-alpha.3) (2026-01-27)


### chore

* prepare alpha release ([8bb0fb2](https://github.com/mrwogu/promptscript/commit/8bb0fb2e643566af2fed08a5cd7bc17420c4dd96))


### Features

* **cli:** add file overwrite protection for prs compile ([9213a1d](https://github.com/mrwogu/promptscript/commit/9213a1d6edecff54333c65226a2ede8ff20ae417))
* **formatting:** add dynamic Prettier configuration support ([c7ceca1](https://github.com/mrwogu/promptscript/commit/c7ceca13928df3449d3ac9f16b1c4749cc48dc2f))

## [1.0.0-alpha.2](https://github.com/mrwogu/promptscript/compare/v1.0.0-alpha.1...v1.0.0-alpha.2) (2026-01-24)


### chore

* prepare alpha.2 release ([449fbcc](https://github.com/mrwogu/promptscript/commit/449fbccc119d34ab2a674cbfcd8cc4cc3012d108))


### Bug Fixes

* **cli:** resolve ESM dynamic require error for simple-git ([748a401](https://github.com/mrwogu/promptscript/commit/748a401377b5b58dff1935b94543f65f11f5360c))
* **formatters:** read devCommands and postWork from [@knowledge](https://github.com/knowledge) block ([83a2727](https://github.com/mrwogu/promptscript/commit/83a272707bf3550142ae440f1a595657bb5704e9))
* sync package.publish.json keywords and description ([ae7481f](https://github.com/mrwogu/promptscript/commit/ae7481fe64639420ba38fc98ea1349bca17cb91d))

## [1.0.0-alpha.1](https://github.com/mrwogu/promptscript/compare/v1.0.0-alpha.1...v1.0.0-alpha.1) (2026-01-23)


### ⚠ BREAKING CHANGES

* All packages now use ES Modules. Consumers must use ESM imports.
* All packages now use ES Modules. Consumers must use ESM imports.

### chore

* prepare alpha.1 release ([01bb952](https://github.com/mrwogu/promptscript/commit/01bb952a967566c0dcd61b80eec2119c06966167))


### refactor

* migrate to pure ESM ([72d0333](https://github.com/mrwogu/promptscript/commit/72d0333580c688c617831885c13a270619817d5b))
* migrate to pure ESM ([8a59387](https://github.com/mrwogu/promptscript/commit/8a59387d6f81ee9db33c46db8e737fe52e705c2e))


### Features

* cli ([d6cfb7c](https://github.com/mrwogu/promptscript/commit/d6cfb7c5ee7262fcfb63f3ee79333fadfb39ee34))
* **cli/diff:** support pager ([c5133f7](https://github.com/mrwogu/promptscript/commit/c5133f7a58f0f03323c8fa925387178e823d9415))
* **cli:** add Antigravity to AI tool detection ([809d055](https://github.com/mrwogu/promptscript/commit/809d055d9b9308059306c6dd8d5893ecdfe8f3b5))
* **cli:** add chokidar watch mode and --registry flag ([afe30a9](https://github.com/mrwogu/promptscript/commit/afe30a93171ae2f08ea3d022b30a1356deca0627))
* **cli:** add Codecov bundle analysis ([b93568f](https://github.com/mrwogu/promptscript/commit/b93568f81835dd62517ff5f290687dd5ef9cb4da))
* **cli:** force init ([5275c14](https://github.com/mrwogu/promptscript/commit/5275c14b9559f16cbc1b4aecf2f8edcf520e51ff))
* **core:** config schema ([2692b4d](https://github.com/mrwogu/promptscript/commit/2692b4d51e1fb20c4df35b5ce6b8264369910bcb))
* **formatters:** copilot agents support ([886f6fc](https://github.com/mrwogu/promptscript/commit/886f6fca9d0a7cd276997a31e62618ef0153322f))
* interactive cli init ([3f77d28](https://github.com/mrwogu/promptscript/commit/3f77d28c1f7644cb9c0620ab4b9f94c01d1ea243))
* **resolver:** add Git registry support for remote configuration sharing ([555e488](https://github.com/mrwogu/promptscript/commit/555e4883c26b45661965d5994cbaf7f43b928d26))
* support conventions ([3ccea55](https://github.com/mrwogu/promptscript/commit/3ccea55eb92e3374a2613bbf975c7b4cae80fcf5))


### Bug Fixes

* **cli:** change registry configuration default to No ([0927050](https://github.com/mrwogu/promptscript/commit/0927050523df7a659ea5eff47c11ae11dba976a6))

## [1.0.0-alpha.1](https://github.com/mrwogu/promptscript/compare/v1.0.0-alpha.0...v1.0.0-alpha.1) (2026-01-23)


### Features

* **cli:** add Antigravity to AI tool detection ([809d055](https://github.com/mrwogu/promptscript/commit/809d055d9b9308059306c6dd8d5893ecdfe8f3b5))
* **resolver:** add Git registry support for remote configuration sharing ([555e488](https://github.com/mrwogu/promptscript/commit/555e4883c26b45661965d5994cbaf7f43b928d26))


### Bug Fixes

* **cli:** change registry configuration default to No ([0927050](https://github.com/mrwogu/promptscript/commit/0927050523df7a659ea5eff47c11ae11dba976a6))


### Miscellaneous Chores

* prepare alpha.1 release ([01bb952](https://github.com/mrwogu/promptscript/commit/01bb952a967566c0dcd61b80eec2119c06966167))

## [1.0.0-alpha.0] - 2026-01-22

### Added

🎉 **PromptScript Language Implementation** - A language for standardizing AI instructions across organizations.

#### Language Features

- **PromptScript Syntax 1.0.0** - Initial language specification for `.prs` files
- **@meta block** - Metadata with `id` and `syntax` fields, optional `org`, `team`, `tags`
- **@inherit directive** - Single inheritance from registry namespaces or relative paths
- **@use directive** - Import fragments for composition with optional aliasing
- **@extend block** - Modify inherited blocks at any nesting level
- **Content blocks:**
  - `@identity` - AI persona definition
  - `@context` - Project context with key-value properties and text
  - `@standards` - Coding standards with nested objects (merged during inheritance)
  - `@restrictions` - Things AI should avoid (concatenated during inheritance)
  - `@shortcuts` - Custom commands (child overrides parent)
  - `@params` - Configurable parameters with types and defaults
  - `@guards` - Validation rules with `globs` for file targeting
  - `@skills` - Reusable AI workflows with tool permissions
  - `@local` - Private instructions (not committed to git)
  - `@knowledge` - Reference documentation
- **Value types:** Strings, numbers, booleans, null, arrays, objects, multi-line text (`"""`)
- **Type expressions:** `range(min..max)`, `enum("a", "b", "c")`

#### Formatters

- **GitHub Copilot** - `simple`, `multifile`, `full` versions with agents support (`.github/copilot-instructions.md`, `.github/agents/`, `.github/skills/`)
- **Claude Code** - `simple`, `multifile`, `full` versions with local memory support (`CLAUDE.md`, `.claude/agents/`, `.claude/skills/`, `CLAUDE.local.md`)
- **Cursor** - `modern`, `multifile`, `legacy` versions (`.cursor/rules/project.mdc`, `.cursorrules`)
- **Google Antigravity** - `simple`, `frontmatter` versions (`.agent/rules/project.md`)
- Output conventions: `markdown` (default) and `xml`
- Path-specific rule generation with glob patterns

#### Internal Packages (bundled into CLI)

- `core` - AST types, error classes, utility functions
- `parser` - PromptScript parser with recovery support
- `resolver` - Resolution for `@inherit`, `@use`, `@extend` with registry support
- `validator` - Semantic validation with custom rule support
- `compiler` - Compilation pipeline with watch mode
- `formatters` - Multiple formatter implementations

#### CLI Features

- `prs init` - Project initialization with auto-detection
  - Tech stack detection (TypeScript, JavaScript, Python, Rust, Go, Java, Ruby, PHP, C#)
  - Framework detection (React, Vue, Angular, Next.js, Django, FastAPI, Express, NestJS, etc.)
  - Existing AI tools detection (GitHub Copilot, Claude Code, Cursor)
  - Interactive configuration wizard
- `prs compile` - Multi-file compilation with watch mode and dry-run support
- `prs validate` - File validation with detailed error reporting
- `prs diff` - Show compilation diff
- `prs pull` - Registry updates

#### Configuration

- `promptscript.yaml` - Project configuration
- Registry configuration with authentication support
- Target configuration for multiple AI platforms
- Validation rules configuration

#### Documentation

- Complete language reference
- API documentation for all 6 packages
- CLI reference guide
- Getting started guide and tutorial
- Multiple examples (minimal, enterprise, skills & local, team setup)
- Package READMEs with ecosystem diagrams

#### Infrastructure

- Nx monorepo with pnpm workspaces
- TypeScript strict mode with 100% type coverage
- Pure ESM packages with NodeNext module resolution
- Comprehensive test suite (Vitest)
- ESLint and Prettier
- Husky pre-commit hooks (format, lint, schema validation)
- TypeDoc for automated API documentation
- MkDocs documentation site with versioning support (mike)
- GitHub Actions CI/CD pipeline
- Code coverage tracking

### Internal Architecture

> All packages below are internal and bundled into `@promptscript/cli`. They are not published separately.

#### core

- AST types and interfaces
- Error classes (`PSError`, `ParseError`, `ResolveError`, `ValidationError`)
- Utility functions for version comparison, paths, AST operations
- Config types: `input`, `watch`, `output`, `registry` with auth support
- Utility exports: `formatPath()`, `diagnostics`, constants

#### parser

- Chevrotain-based lexer and parser
- CST to AST transformation
- `parse()` and `parseOrThrow()` API
- `parseFile()` function with recovery option
- Error recovery for better diagnostics

#### resolver

- `@inherit`, `@use`, `@extend` resolution
- File loader with registry support
- `RegistryInterface` for custom registry implementations
- Standalone `resolve()` function for programmatic use

#### validator

- Required fields validation
- Semantic version format checking
- Custom rule support
- Standalone `validate()` function
- `removeRule()` API for dynamic rule management
- `formatters` export for formatting validation results

#### compiler

- Resolve → Validate → Format pipeline
- Watch mode with chokidar for file monitoring
- Dry-run support
- Standalone `compile()` function

#### formatters

- **GitHub Copilot** - `simple`, `multifile`, `full` versions with agents support
- **Claude Code** - `simple`, `multifile`, `full` versions
- **Cursor** - `modern`, `multifile`, `legacy` versions
- **Antigravity** - `simple`, `frontmatter` versions
- Output conventions: `markdown` or `xml`
- Base formatter class for custom implementations
- Standalone `format()` functions for each formatter

#### cli (published)

- `prs init` - Initialize project with auto-detection
  - Tech stack detection (TypeScript, JavaScript, Python, Rust, Go, Java, Ruby, PHP, C#)
  - Framework detection (React, Vue, Angular, Next.js, Django, FastAPI, etc.)
  - Existing AI tools detection (GitHub, Claude, Cursor)
- `prs compile` - Compile to target formats with watch mode support
- `prs validate` - Validate files
- `prs diff` - Show output diff
- `prs pull` - Pull registry updates with `--registry` flag

### Configuration

- `promptscript.yaml` configuration file
- Registry and targets configuration with authentication
- Validation rules configuration
- Support for multiple output formats per target

### Documentation

- Complete language reference
- CLI and configuration reference
- Getting started guide and tutorial
- API documentation for all 6 packages
- Multiple examples and best practices

### Infrastructure

- Nx monorepo with pnpm workspaces
- TypeScript strict mode
- Pure ESM packages with NodeNext module resolution
- Comprehensive test suite with Vitest
- ESLint and Prettier for code quality
- Husky pre-commit hooks
- TypeDoc for automated API documentation
- MkDocs documentation site with versioning (mike)
- GitHub Actions CI/CD pipeline
