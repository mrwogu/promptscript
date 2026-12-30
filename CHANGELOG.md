# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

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
