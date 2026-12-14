// Bọc worker của Tesseract: dữ liệu ngôn ngữ lấy từ file .js của chính app thay vì tải từ mạng ngoài.
(function () {
  var realFetch = self.fetch ? self.fetch.bind(self) : null;
  self.fetch = function (url, opts) {
    var m = String(url).match(/\/(vie|eng)\.traineddata(\.gz)?$/);
    if (m) {
      return new Promise(function (resolve, reject) {
        try {
          if (!self['LANG_' + m[1]]) importScripts('../lang/' + m[1] + '.js');
          var s = atob(self['LANG_' + m[1]]), u = new Uint8Array(s.length);
          for (var i = 0; i < s.length; i++) u[i] = s.charCodeAt(i);
          resolve(new Response(u, { status: 200 }));
        } catch (e) { reject(e); }
      });
    }
    return realFetch(url, opts);
  };
  importScripts('worker.min.js');
})();
