/* Display only: show all ASCII digits as Persian digits in visible text (inputs and code stay untouched). */
    (function () {
      var SKIP_TAGS = { SCRIPT: 1, STYLE: 1, TEXTAREA: 1, INPUT: 1, SELECT: 1, OPTION: 1, CODE: 1, PRE: 1, KBD: 1, SAMP: 1 };
      var SKIP_SEL = 'input,textarea,select,script,style,code,pre,kbd,samp,[data-raw-digits],[contenteditable="true"]';
      function toFa(v) { return v.replace(/[0-9]/g, function (d) { return '۰۱۲۳۴۵۶۷۸۹'[Number(d)]; }); }
      function convertTextNode(node) {
        var parent = node.parentNode;
        if (!parent || parent.nodeType !== 1) return;
        if (SKIP_TAGS[parent.tagName]) return;
        if (parent.closest && parent.closest(SKIP_SEL)) return;
        var v = node.nodeValue;
        if (!v || !/[0-9]/.test(v)) return;
        var nv = toFa(v);
        if (nv !== v) node.nodeValue = nv;
      }
      function walk(root) {
        if (!root) return;
        if (root.nodeType === 3) { convertTextNode(root); return; }
        if (root.nodeType !== 1 && root.nodeType !== 9 && root.nodeType !== 11) return;
        if (root.nodeType === 1 && (SKIP_TAGS[root.tagName] || (root.closest && root.closest(SKIP_SEL)))) return;
        var w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null, false);
        var n;
        while ((n = w.nextNode())) convertTextNode(n);
      }
      function start() {
        walk(document.body);
        try {
          var mo = new MutationObserver(function (muts) {
            for (var i = 0; i < muts.length; i++) {
              var m = muts[i];
              if (m.type === 'characterData') convertTextNode(m.target);
              else for (var j = 0; j < m.addedNodes.length; j++) walk(m.addedNodes[j]);
            }
          });
          mo.observe(document.body, { childList: true, subtree: true, characterData: true });
        } catch (e) {}
      }
      if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
      else start();
    })();
