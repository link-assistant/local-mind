The published 2.4.0 manifest still pins command-stream 4.0.2. Although the direct meta-language dependency moved to 3.5.1, the older runner pulls in meta-language 0.46.0, peggy 5.1.0, @peggyjs/from-mem 3.1.3 and semver 7.7.4. npm reports [GHSA-rfgr-cjwv-66j6](https://github.com/advisories/GHSA-rfgr-cjwv-66j6) on a fresh install. This describes dependency resolution, without making any claim about exploitability.

Run in a new directory with Node 26 and npm 12.

```sh
npm init -y
npm install --ignore-scripts --no-audit @link-foundation/sensitive-data-sanitizer@2.4.0
npm ls command-stream meta-language peggy @peggyjs/from-mem semver
npm audit --omit=dev --audit-level=low
```

This also affects consumers of start-command 1.3.0 that depend on this package. A consuming project can override the sanitizer's command-stream to 4.1.2 in its root manifest. An npm library's overrides do not propagate to its users. In Local Mind we can bundle only the Start formatters we use and leave the unused CLI graph out of the published runtime.

Please update the JavaScript dependency to command-stream 4.1.2, refresh the locks and test the packaged sanitizer in an empty consumer without overrides. The [runner change](https://github.com/link-foundation/command-stream/pull/284) also fixes per-command trace control.
