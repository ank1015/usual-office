import { htmlFragment, textFragment } from '../clipboard.ts';
import { fitPicture } from './edits.ts';
import { embeddedPicture, type Picture, readPicture } from './files.ts';

/** HTML supplies image positions. A file flavor can supply the bytes for the same image. */
export async function pastedPictures(
  html: string | undefined,
  text: string | undefined,
  files: File[],
  limit: { width: number; height: number },
) {
  const template = document.createElement('template');
  template.innerHTML = html ?? '';
  const images = [...template.content.querySelectorAll('img')];
  const read = async (file: File, alt?: string) => {
    const picture = await readPicture(file);
    return { ...picture, ...fitPicture(picture, limit), ...(alt && { alt }) };
  };
  const inline = await Promise.all(
    images.map(async (img, i) => {
      const file = embeddedPicture(img.getAttribute('src') ?? '') ?? files[i];
      return file && read(file, img.alt);
    }),
  );
  const extra = await Promise.all(files.slice(images.length).map((file) => read(file)));
  let paragraphs = html ? htmlFragment(html, inline) : [];
  if (!paragraphs.some((p) => p.runs?.length)) paragraphs = textFragment(text ?? '');
  const last = paragraphs.at(-1);
  if (last && extra.length) {
    last.runs = [
      ...(last.runs ?? []),
      ...extra.map((object: Picture) => ({ text: '\uFFFC', object })),
    ];
  }
  return paragraphs;
}
