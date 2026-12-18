// Parse selected OOXML text parts in the preview child. No extraction to disk,
// external relationships, macros, formula evaluation or embedded objects.
import yauzl from 'yauzl'
import {SaxesParser} from 'saxes'
import {promisify} from 'node:util'

export async function office(data){
  const zip=await promisify(yauzl.fromBuffer)(data,{lazyEntries:true})
  if(zip.entryCount>3000)throw Error('Too many entries')
  const parts=[]
  let remaining=12*1024*1024
  await new Promise((resolve,reject)=>{
    zip.on('error',reject).on('end',resolve).on('entry',entry=>{
      if(/^(word\/document|ppt\/slides\/slide\d+|xl\/(sharedStrings|worksheets\/sheet\d+))\.xml$/.test(entry.fileName)){
        remaining-=entry.uncompressedSize
        if(remaining<0 || parts.length>=256 || entry.isEncrypted())return reject(Error('Unsupported package'))
        parts.push(entry)
      }
      zip.readEntry()
    })
    zip.readEntry()
  })
  parts.sort((a,b)=>a.fileName.localeCompare(b.fileName,'en',{numeric:true}))
  const strings=[]
  let text=''
  for(const part of parts){
    const shared=part.fileName==='xl/sharedStrings.xml'
    if(!shared && !part.fileName.startsWith('word/'))text+='\n'+part.fileName+'\n'
    const stream=await promisify(zip.openReadStream.bind(zip))(part)
    const parser=new SaxesParser()
    let tag='',type='',value=''
    parser.on('doctype',()=>{throw Error('DTD unsupported')})
    parser.on('opentag',node=>{
      tag=node.name.split(':').pop()
      if(tag==='c'){type=node.attributes.t;value='';text+=(node.attributes.r||'')+'='}
      if(tag==='si')value=''
    })
    parser.on('text',s=>{
      if(tag==='t' && !shared)text+=s
      else if(tag==='t'||tag==='v')value+=s
    })
    parser.on('closetag',node=>{
      const end=node.name.split(':').pop()
      if(end==='si')strings.push(value)
      if(end==='c')text+=(type==='s'?strings[Number(value)]||'':value)+' '
      if(end==='p'||end==='row')text+='\n'
      tag=''
    })
    stream.setEncoding('utf8')
    for await(const chunk of stream){
      parser.write(chunk)
      if(text.length>16000)return {text:text.slice(0,16000),truncated:true}
    }
    parser.close()
  }
  return text.trim()?{text,truncated:false}:{}
}
