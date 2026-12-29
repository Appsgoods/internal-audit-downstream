import { Extension } from "@tiptap/core";

export type FontSizeOptions = {
  /** Daftar tipe (mark) tempat atribut font-size dipasang. */
  types: string[];
};

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    fontSize: {
      /** Terapkan ukuran font pada seleksi, mis. setFontSize({ fontSize: "11pt" }). */
      setFontSize: (options: { fontSize: string }) => ReturnType;
      /** Lepas ukuran font dari seleksi. */
      unsetFontSize: () => ReturnType;
    };
  }
}

/** "11" → "11pt"; "11pt" tetap "11pt". */
function toPt(value: string): string {
  const trimmed = value.trim();
  return /^\d+(\.\d+)?$/.test(trimmed) ? `${trimmed}pt` : trimmed;
}

/**
 * Ekstensi TipTap v2 untuk ukuran font (span style="font-size: …").
 * TipTap v2 tidak menyediakan paket resmi font-size, jadi ekstensi lokal ini
 * menempel pada mark `textStyle` — pola yang sama dengan FontFamily resmi v2.
 */
export const FontSize = Extension.create<FontSizeOptions>({
  name: "fontSize",
  addOptions() {
    return { types: ["textStyle"] };
  },
  addGlobalAttributes() {
    return [
      {
        types: this.options.types,
        attributes: {
          fontSize: {
            default: null,
            parseHTML: (element: HTMLElement) => element.style.fontSize || null,
            renderHTML: (attributes: { fontSize?: string | null }) =>
              attributes.fontSize ? { style: `font-size: ${attributes.fontSize}` } : {},
          },
        },
      },
    ];
  },
  addCommands() {
    return {
      setFontSize:
        ({ fontSize }) =>
        ({ chain }) =>
          chain().setMark("textStyle", { fontSize: toPt(fontSize) }).run(),
      unsetFontSize:
        () =>
        ({ chain }) =>
          chain().setMark("textStyle", { fontSize: null }).removeEmptyTextStyle().run(),
    };
  },
});

export default FontSize;
