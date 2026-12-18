// Run as a short-lived child without the relay environment. No remote resources.
import {readFileSync} from 'node:fs'
const data=readFileSync(0)
let result={}
if(process.argv[2]==='office'){
  const {office}=await import('./office.js')
  result=await office(data)
}else if(process.argv[2]==='pdf'){
  const {getDocument}=await import('pdfjs-dist/legacy/build/pdf.mjs')
  const pdf=await getDocument({data:new Uint8Array(data),verbosity:0,isEvalSupported:false,
    useSystemFonts:false,disableFontFace:true,disableAutoFetch:true}).promise
  let text='',pages=0
  for(let n=1;n<=Math.min(20,pdf.numPages)&&text.length<16001;n++){
    const page=await pdf.getPage(n)
    const content=await page.getTextContent()
    text+=content.items.map(i=>i.str).join(' ')+'\n'
    pages++
    page.cleanup()
  }
  if(text.trim())result={text:text.slice(0,16000),truncated:text.length>16000||pages<pdf.numPages}
}else{
  const {default:sharp}=await import('sharp')
  const image=sharp(data,{limitInputPixels:32000000,pages:1})
  const jpeg=await image.rotate().resize(1536,1536,{fit:'inside',withoutEnlargement:true})
    .flatten({background:'#ffffff'}).jpeg({quality:84}).toBuffer()
  result={image:jpeg.toString('base64')}
}
process.stdout.write(JSON.stringify(result))
