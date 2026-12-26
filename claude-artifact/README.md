# claude.ai artifact version

`index.html` is the page published as a claude.ai artifact. It uses the viewer's Claude sign-in and the artifact database
(`db`, `user` and `sample` capabilities), and reads the shared daily price documents from the `prices` collection.
It needs the same data and picture files as the website: `catalog.json`, `sealed.json`, `fp.json`, `s/*.webp`, `p/*.webp`
(from `netlify-site/public/` and `tools/`), published together with `index.html`.
An artifact version may hold at most 512 files and 256 MiB.
