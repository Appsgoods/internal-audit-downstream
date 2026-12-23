import { Mark, mergeAttributes } from "@tiptap/core";

// Mark komentar: teks terpilih diberi anchor_id yang sama dengan komentar di D1.
export const CommentMark = Mark.create({
  name: "comment",
  addAttributes() {
    return {
      anchorId: {
        default: null,
        parseHTML: (element) => element.getAttribute("data-anchor-id"),
        renderHTML: (attributes) => (attributes.anchorId ? { "data-anchor-id": attributes.anchorId } : {}),
      },
    };
  },
  parseHTML() {
    return [{ tag: "span[data-anchor-id]" }];
  },
  renderHTML({ HTMLAttributes }) {
    return ["span", mergeAttributes(HTMLAttributes, { class: "report-comment-mark" }), 0];
  },
});
