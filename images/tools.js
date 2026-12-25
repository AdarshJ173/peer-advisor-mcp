import { readFileSync } from 'node:fs'
import { z } from 'zod'
import { preview } from '../attachments.js'

// Change the version when the widget changes. Clients cache templates by URI.
const template = 'ui://peer-advisor/images-v1.html'
const html = readFileSync(new URL('./widget.html', import.meta.url), 'utf8')

export function imageTools(server, { origin, store, ask, fields, effort }) {
  server.registerResource('generated-images', template, { mimeType: 'text/html;profile=mcp-app' }, () => ({
    contents: [{ uri: template, mimeType: 'text/html;profile=mcp-app', text: html,
      _meta: { ui: { prefersBorder: false, csp: { connectDomains: [], resourceDomains: [origin] } } } }]
  }))
  server.registerTool('generate_image', {
    title: 'Generate image',
    description: 'Create or edit an image with Perplexity. Describe the full image in prompt. Attach reference images to edit them. Uses the owner\'s Perplexity credits and usually takes one to several minutes, so expect a pending ticket: poll it with check_answer and never resubmit. When answered, call show_image with the returned url values to display the originals in the chat.',
    inputSchema: { prompt: z.string().trim().min(1).max(30000), attachments: fields.attachments, model: fields.model, effort, seconds: fields.seconds }
  }, ({ prompt, ...input }, ctx) => ask('perplexity', { ...input, question: prompt, output: 'image' }, ctx))
  server.registerTool('show_image', {
    title: 'Show image',
    description: 'Display generated images in the chat at full quality. Pass the url values from an answered generate_image, ask_peer or check_answer result. If the image does not appear, give the user the url as a link.',
    inputSchema: { urls: z.array(z.string().max(300)).min(1).max(4) },
    annotations: { readOnlyHint: true, openWorldHint: false },
    _meta: { ui: { resourceUri: template }, 'ui/resourceUri': template, 'openai/outputTemplate': template }
  }, async ({ urls }) => {
    const images = [], content = []
    for (const url of urls) {
      const image = store.read(url)
      if (!image) throw new Error('Unknown or expired image link. Use the exact url from the answer.')
      images.push({ url, name: image.name, type: image.type, size: image.data.length, sha256: image.sha256 })
      const { image: data } = await preview(image.data, 'image')
      if (data) content.push({ type: 'image', mimeType: 'image/jpeg', data })
    }
    return { structuredContent: { images }, content: [{ type: 'text', text: JSON.stringify({ images,
      next: 'If no image appears in the chat, give the user each url as a Markdown image and link.' }) }, ...content] }
  })
}
