
export const CROP_MODES = ['original', '1:1', '4:3', '3:4'];

export async function renderImage(file, s) {
  if (!file || file.size > 3145728 ||
      !['image/jpeg','image/png','image/webp'].includes(file.type)) {
    throw Error('Invalid image');
  }

  const bitmap = await createImageBitmap(file);

  try {
    const w = bitmap.width;
    const h = bitmap.height;

    if (w > 4096 || h > 4096 || w*h > 16000000) {
      throw Error('Image dimensions exceed limits');
    }

    const angle = s.rotate * Math.PI / 180;
    const rw = Math.abs(Math.cos(angle))*w +
               Math.abs(Math.sin(angle))*h;
    const rh = Math.abs(Math.sin(angle))*w +
               Math.abs(Math.cos(angle))*h;

    const ratio = ({
      '1:1': 1,
      '4:3': 4/3,
      '3:4': 3/4
    })[s.crop] || rw/rh;

    const fw = Math.min(rw, rh*ratio);
    const fh = fw/ratio;
    const scale = Math.min(1, 2048/Math.max(fw,fh));

    const canvas = document.createElement('canvas');

    canvas.width = Math.max(1, Math.round(fw*scale));
    canvas.height = Math.max(1, Math.round(fh*scale));

    const ctx = canvas.getContext('2d');

    if (!ctx || !('filter' in ctx)) {
      throw Error('Browser does not support image editing');
    }

    ctx.translate(canvas.width/2, canvas.height/2);
    ctx.rotate(angle);

    const zoom = scale*s.zoom/100;

    ctx.scale(
      zoom*(s.flipH ? -1 : 1),
      zoom*(s.flipV ? -1 : 1)
    );

    ctx.filter =
      'brightness('+s.brightness+'%) '+
      'contrast('+s.contrast+'%) '+
      'saturate('+s.saturation+'%)';

    ctx.drawImage(bitmap,-w/2,-h/2);

    return canvas;
  } finally {
    bitmap.close();
  }
}

export async function exportEditedImage(file, settings) {
  const canvas = await renderImage(file, settings);

  for (const quality of [0.9,0.8,0.65,0.5]) {
    const blob = await new Promise(resolve =>
      canvas.toBlob(resolve,'image/webp',quality)
    );

    if (blob?.type === 'image/webp' &&
        blob.size > 0 && blob.size <= 3145728) {
      return new File([blob],'edited.webp',{
        type:'image/webp'
      });
    }
  }

  throw Error('Image export failed or exceeds 3 MiB');
}
