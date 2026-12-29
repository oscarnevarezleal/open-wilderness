import { defineConfig, type Plugin } from 'vite';

/** `npm run build:artifact`: one self-contained page, without the address search, for hosts that block outside requests. */
function singlePage(): Plugin {
  const swap = (html: string, from: string | RegExp, to: string) => {
    const out = html.replace(from, () => to);
    if (out === html) throw new Error(`index.html changed: nothing matches ${from}`);
    return out;
  };
  return {
    name: 'single-page',
    enforce: 'post',
    generateBundle(_, bundle) {
      const page = bundle['index.html'];
      if (page?.type !== 'asset') throw new Error('No index.html in the bundle');
      let html = String(page.source), script = '';
      for (const [name, file] of Object.entries(bundle)) {
        if (file.type === 'chunk') script += file.code;
        else if (name.endsWith('.css')) html = swap(html, /<link rel="stylesheet"[^>]*>/, `<style>${file.source}</style>`);
        else continue;
        delete bundle[name];
      }
      html = swap(html, /<script type="module"[^>]*><\/script>/, '');
      html = swap(html, '</title>', '</title>\n<meta name="claude:search" content="A 3D open-world running game in the browser. A hooded figure runs through an endless suburb at night, lit by street lamps; keep running and trees burst up, animals assemble from shards, and the night breaks into a white void. Players can write letters that grow as branches. An exploration game and interactive music film.">');
      html = swap(html, '<body>', '<body class="offline">');
      html = swap(html, 'Where did you grow up?', 'Run until the night gives way.');
      html = swap(html, 'Or run through a town that never existed', 'Start running');
      page.source = swap(html, '</body>', `<script type="module">${script.replaceAll('</script', '<\\/script')}</script></body>`);
    },
  };
}

export default defineConfig(({ mode }) => ({
  plugins: mode === 'artifact' ? [singlePage()] : [],
  build: { outDir: mode === 'artifact' ? 'dist-artifact' : 'dist', chunkSizeWarningLimit: 800 },
}));
