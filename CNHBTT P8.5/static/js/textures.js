/**
 * Procedural 16x16 Pixel-Art Textures (Siêu nhẹ - chỉ vài KB RAM, NearestFilter sắc nét)
 */
window.MCTextures = (function () {
  function makeCanvasTexture(size, drawFn, repeatX = 1, repeatY = 1) {
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    drawFn(ctx, size);

    const tex = new THREE.CanvasTexture(canvas);
    tex.magFilter = THREE.NearestFilter;
    tex.minFilter = THREE.NearestFilter;
    tex.generateMipmaps = false;
    if (repeatX !== 1 || repeatY !== 1) {
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(repeatX, repeatY);
    }
    return tex;
  }

  function noiseFill(ctx, size, palette, seed = 1) {
    let s = seed;
    const rand = () => {
      s = (s * 16807) % 2147483647;
      return (s - 1) / 2147483646;
    };
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        ctx.fillStyle = palette[Math.floor(rand() * palette.length)];
        ctx.fillRect(x, y, 1, 1);
      }
    }
  }

  function createAll() {
    const grassTop = makeCanvasTexture(16, (ctx, s) => {
      noiseFill(ctx, s, ['#5b9b37', '#63a63c', '#518c2f', '#6eb344'], 11);
    }, 40, 40);

    const cobble = makeCanvasTexture(16, (ctx, s) => {
      noiseFill(ctx, s, ['#7d7d7d', '#8c8c8c', '#6c6c6c', '#999999'], 22);
      ctx.fillStyle = '#555555';
      for (let i = 0; i < 16; i += 4) {
        ctx.fillRect(0, i, 16, 1);
      }
    }, 3, 24);

    const wood = makeCanvasTexture(16, (ctx, s) => {
      noiseFill(ctx, s, ['#9c7546', '#a8804f', '#8a653a'], 33);
      ctx.fillStyle = '#6e4e2a';
      for (let y = 0; y < 16; y += 4) {
        ctx.fillRect(0, y, 16, 1);
      }
    });

    const log = makeCanvasTexture(16, (ctx, s) => {
      noiseFill(ctx, s, ['#614728', '#543d21', '#6e522f'], 44);
      ctx.fillStyle = '#3f2c17';
      ctx.fillRect(3, 0, 2, 16);
      ctx.fillRect(10, 0, 2, 16);
    });

    const brick = makeCanvasTexture(16, (ctx, s) => {
      ctx.fillStyle = '#a0493c';
      ctx.fillRect(0, 0, s, s);
      ctx.fillStyle = '#c9c2b8';
      for (let y = 0; y < 16; y += 4) {
        ctx.fillRect(0, y, 16, 1);
        const offset = (y / 4) % 2 === 0 ? 0 : 4;
        for (let x = offset; x < 16; x += 8) {
          ctx.fillRect(x, y, 1, 4);
        }
      }
    });

    const leaf = makeCanvasTexture(16, (ctx, s) => {
      noiseFill(ctx, s, ['#2d6e24', '#38822d', '#22591b', '#419434'], 55);
    });

    const glass = makeCanvasTexture(16, (ctx, s) => {
      ctx.fillStyle = '#9bd5f5';
      ctx.fillRect(0, 0, s, s);
      ctx.fillStyle = '#d6f1ff';
      ctx.fillRect(2, 2, 4, 4);
      ctx.strokeStyle = '#5a8ba6';
      ctx.strokeRect(0.5, 0.5, 15, 15);
    });

    const villagerFace = makeCanvasTexture(16, (ctx) => {
      ctx.fillStyle = '#bd8b68';
      ctx.fillRect(0, 0, 16, 16);
      // Lông mày rậm đặc trưng Villager
      ctx.fillStyle = '#4a301f';
      ctx.fillRect(2, 4, 12, 2);
      // Mắt xanh lá
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(3, 6, 3, 2);
      ctx.fillRect(10, 6, 3, 2);
      ctx.fillStyle = '#2d7a36';
      ctx.fillRect(4, 6, 2, 2);
      ctx.fillRect(10, 6, 2, 2);
      // Mũi to Villager
      ctx.fillStyle = '#a3714e';
      ctx.fillRect(6, 7, 4, 6);
    });

    const zombieFace = makeCanvasTexture(16, (ctx) => {
      noiseFill(ctx, 16, ['#4e7d3e', '#588c46', '#416933'], 77);
      // Mắt đen
      ctx.fillStyle = '#182414';
      ctx.fillRect(3, 6, 3, 2);
      ctx.fillRect(10, 6, 3, 2);
      // Miệng
      ctx.fillStyle = '#2b4522';
      ctx.fillRect(5, 11, 6, 2);
    });

    return {
      grassTop,
      cobble,
      wood,
      log,
      brick,
      leaf,
      glass,
      villagerFace,
      zombieFace
    };
  }

  return { createAll };
})();
