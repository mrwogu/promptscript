# MarkerMode

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Type Alias: MarkerMode

> **MarkerMode** = `"timestamp"` \| `"static"` \| `"none"`

Defined in: [core/src/utils/markers.ts:139](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/core/src/utils/markers.ts#L139)

How generated files are marked.
- `timestamp`: marker with the generation time (honours `SOURCE_DATE_EPOCH`)
- `static`: marker without a time, so output is byte-for-byte reproducible
- `none`: no marker; ownership comes from the generated files manifest