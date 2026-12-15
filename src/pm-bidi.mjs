// pm-bidi — a ProseMirror plugin for mixed-direction text (the claude.ai input box is built on ProseMirror via TipTap).
// It never changes the document: it only adds decorations, recomputed on every change.
//  - Each paragraph gets a dir from its frame (paragraphDir), with the whole document as context.
//  - Each opposite-direction run becomes an inline <bdi dir> decoration, so pairs like
//    «الناش» instead of «الناس» don't swap places, even while typing.
//  - Copied text gets no invisible characters: decorations exist only in the DOM.
//  - The blocks option keeps each isolate whole when lines wrap (class="bidi-block", CSS in rtl-fix.css). It's off
//    by default: while typing, an isolate at the end of a line would jump to the next line whole with every word.
//    The input box has no nested isolates: ProseMirror would split the outer decoration around the inner one.
import { Plugin } from 'prosemirror-state';
import { Decoration, DecorationSet } from 'prosemirror-view';
import { paragraphDir, segment, reader } from './rtl-fix.mjs';

const OBJ = '￼';

// Textblock content in ProseMirror position coordinates: a character is 1 position, so is a leaf inline node.
function blockText(node) {
  let s = '';
  node.forEach(ch => { s += ch.isText ? ch.text : OBJ; });
  return s;
}

function build(doc, rd, blocks) {
  const decos = [];
  const ctx = paragraphDir(doc.textBetween(0, doc.content.size, '\n', OBJ), rd.dir, null);
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true;
    if (node.type.spec.code) return false;                  // code block: CSS sets its direction (ltr)
    const text = blockText(node);
    const dir = paragraphDir(text, rd, ctx);
    decos.push(Decoration.node(pos, pos + node.nodeSize, { dir }));
    let off = 0;
    for (const s of segment(text, dir)) {
      if (s.isolate && !/^￼+$/.test(s.text)) {
        decos.push(Decoration.inline(pos + 1 + off, pos + 1 + off + s.text.length, { nodeName: 'bdi', dir: s.isolate, ...(blocks ? { class: 'bidi-block' } : {}) }));
      }
      off += s.text.length;
    }
    return false;
  });
  return DecorationSet.create(doc, decos);
}

export function bidiPlugin(options = {}) {
  const rd = reader(options.ui ?? 'en');
  const blocks = options.blocks ?? false;
  return new Plugin({
    state: {
      init: (_, state) => build(state.doc, rd, blocks),
      apply: (tr, old) => (tr.docChanged ? build(tr.doc, rd, blocks) : old),
    },
    props: {
      decorations(state) { return this.getState(state); },
    },
  });
}
