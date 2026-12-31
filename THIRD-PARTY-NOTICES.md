# 读 · 行第三方声明

项目许可见 LICENSE。第三方权利及免责声明独立适用。插件原文见 LICENSES/，Bridge 原文见 bridge/LICENSES/ 或独立包 LICENSES/。独立 Bridge 仅使用下表 Bridge 通信行。JSZip 原许可文件中保留另一选项的全文。

实际构建直接读取 22 个第三方包。JSZip 使用 MIT 选项。其预构建浏览器文件与 [3.10.1 上游文件](https://github.com/Stuk/jszip/blob/v3.10.1/dist/jszip.min.js)一致。另列的 4 个内嵌组件版本按[该标签锁文件](https://github.com/Stuk/jszip/blob/v3.10.1/package-lock.json)推定，未独立还原全部编译输入。例如项目锁中的 pako 1.0.11 不代表浏览器文件内嵌版本。

|组件名称|当前版本|来源|使用位置|许可协议|允许商用|允许闭源集成|必须保留的声明|风险|处理建议|
|---|---|---|---|---|---|---|---|---|---|
|@noble/hashes|1.8.0|https://www.npmjs.com/package/@noble/hashes/v/1.8.0|阅读与导图 · 直接|MIT|是，依条款|是，依条款|版权和 MIT 全文|低|保留并随包附声明|
|@socket.io/component-emitter|3.1.2|https://www.npmjs.com/package/@socket.io/component-emitter/v/3.1.2|Bridge 通信 · 间接|MIT|是，依条款|是，依条款|版权和 MIT 全文|低|保留并随包附声明|
|@svgdotjs/svg.js|3.2.0|https://www.npmjs.com/package/@svgdotjs/svg.js/v/3.2.0|阅读与导图 · 间接|MIT|是，依条款|是，依条款|版权和 MIT 全文|低|保留并随包附声明|
|bmp-js|0.1.0|https://www.npmjs.com/package/bmp-js/v/0.1.0|本机截图识别 · 间接|MIT|是，依条款|是，依条款|版权和 MIT 全文|低|保留并随包附声明|
|debug|4.4.3|https://www.npmjs.com/package/debug/v/4.4.3|Bridge 通信 · 间接|MIT|是，依条款|是，依条款|版权和 MIT 全文|低|保留并随包附声明|
|deepmerge|1.5.2|https://www.npmjs.com/package/deepmerge/v/1.5.2|阅读与导图 · 间接|MIT|是，依条款|是，依条款|版权和 MIT 全文|低|保留并随包附声明|
|engine.io-client|6.6.6|https://www.npmjs.com/package/engine.io-client/v/6.6.6|Bridge 通信 · 间接|MIT|是，依条款|是，依条款|版权和 MIT 全文|低|保留并随包附声明|
|engine.io-parser|5.2.3|https://www.npmjs.com/package/engine.io-parser/v/5.2.3|Bridge 通信 · 间接|MIT|是，依条款|是，依条款|版权和 MIT 全文|低|保留并随包附声明|
|eventemitter3|4.0.7|https://www.npmjs.com/package/eventemitter3/v/4.0.7|阅读与导图 · 间接|MIT|是，依条款|是，依条款|版权和 MIT 全文|低|保留并随包附声明|
|is-url|1.2.4|https://www.npmjs.com/package/is-url/v/1.2.4|本机截图识别 · 间接|MIT|是，依条款|是，依条款|版权和 MIT 全文|低|保留并随包附声明|
|jszip|3.10.1|https://www.npmjs.com/package/jszip/v/3.10.1|阅读与导图 · 直接|(MIT OR GPL-3.0-or-later)|是，依条款|是，依条款|选 MIT，保留版权与完整许可文件|中|保留并复核上游原文及内嵌内容|
|ms|2.1.3|https://www.npmjs.com/package/ms/v/2.1.3|Bridge 通信 · 间接|MIT|是，依条款|是，依条款|版权和 MIT 全文|低|保留并随包附声明|
|regenerator-runtime|0.13.11|https://www.npmjs.com/package/regenerator-runtime/v/0.13.11|本机截图识别 · 间接|MIT|是，依条款|是，依条款|版权和 MIT 全文|低|保留并随包附声明|
|simple-mind-map|0.14.0-fix.3|https://www.npmjs.com/package/simple-mind-map/v/0.14.0-fix.3|阅读与导图 · 直接|MIT|是，依条款|是，依条款|版权和 MIT 全文|中|保留并复核上游原文及内嵌内容|
|socket.io-client|4.8.3|https://www.npmjs.com/package/socket.io-client/v/4.8.3|Bridge 通信 · 直接|MIT|是，依条款|是，依条款|版权和 MIT 全文|低|保留并随包附声明|
|socket.io-parser|4.2.7|https://www.npmjs.com/package/socket.io-parser/v/4.2.7|Bridge 通信 · 间接|MIT|是，依条款|是，依条款|版权和 MIT 全文|低|保留并随包附声明|
|tesseract.js|7.0.0|https://www.npmjs.com/package/tesseract.js/v/7.0.0|本机截图识别 · 直接|Apache-2.0|是，依条款|是，依条款|许可证、适用 NOTICE 和署名，标注修改，遵守专利条款|低|保留并随包附声明|
|tesseract.js-core|7.0.0|https://www.npmjs.com/package/tesseract.js-core/v/7.0.0|本机截图识别 · 间接|Apache-2.0|是，依条款|是，依条款|许可证、适用 NOTICE 和署名，标注修改，遵守专利条款|低|保留并随包附声明|
|uuid|9.0.1|https://www.npmjs.com/package/uuid/v/9.0.1|阅读与导图 · 间接|MIT|是，依条款|是，依条款|版权和 MIT 全文|低|保留并随包附声明|
|wasm-feature-detect|1.10.1|https://www.npmjs.com/package/wasm-feature-detect/v/1.10.1|本机截图识别 · 间接|Apache-2.0|是，依条款|是，依条款|许可证、适用 NOTICE 和署名，标注修改，遵守专利条款|低|保留并随包附声明|
|ws|8.21.3|https://www.npmjs.com/package/ws/v/8.21.3|Bridge 通信 · 间接|MIT|是，依条款|是，依条款|版权和 MIT 全文|低|保留并随包附声明|
|xmlhttprequest-ssl|2.1.2|https://www.npmjs.com/package/xmlhttprequest-ssl/v/2.1.2|Bridge 通信 · 间接|MIT|是，依条款|是，依条款|版权和 MIT 全文|中|保留并复核上游原文及内嵌内容|
|pako|1.0.5（推定）|https://www.npmjs.com/package/pako/v/1.0.5|EPUB · JSZip 内嵌|MIT 及 zlib 声明|是，依条款|是，依条款|见 EPUB-ZIP-transitive.txt，保留作者和全部条件|中|保留，升级时复核内嵌版本|
|lie|3.3.0（推定）|https://www.npmjs.com/package/lie/v/3.3.0|EPUB · JSZip 内嵌|MIT|是，依条款|是，依条款|见 EPUB-ZIP-transitive.txt，保留作者和全部条件|中|保留，升级时复核内嵌版本|
|immediate|3.0.6（推定）|https://www.npmjs.com/package/immediate/v/3.0.6|EPUB · JSZip 内嵌|MIT|是，依条款|是，依条款|见 EPUB-ZIP-transitive.txt，保留作者和全部条件|中|保留，升级时复核内嵌版本|
|setimmediate|1.0.5（推定）|https://www.npmjs.com/package/setimmediate/v/1.0.5|EPUB · JSZip 内嵌|MIT|是，依条款|是，依条款|见 EPUB-ZIP-transitive.txt，保留作者和全部条件|中|保留，升级时复核内嵌版本|
