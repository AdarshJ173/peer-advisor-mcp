import {Client} from '@modelcontextprotocol/sdk/client/index.js'
import {InMemoryTransport} from '@modelcontextprotocol/sdk/inMemory.js'
import {relay} from '../relay.js'

// This read-only check never registers a client, issues credentials or queues a job.
export async function checkWorkspace(room){
  const [left,right]=InMemoryTransport.createLinkedPair()
  const server=relay(room)
  const client=new Client({name:'workspace-check',version:'1'})
  try{
    await server.connect(left)
    await client.connect(right)
    const {tools}=await client.listTools()
    const result=await client.callTool({name:'advisor_status',arguments:{}})
    if(result.isError)throw Error('Status unavailable')
    const status=JSON.parse(result.content[0].text)
    const recent=Object.values(status).filter(v=>v.polledWithin45s).length
    return {tools:tools.length,recent}
  }finally{
    await Promise.allSettled([client.close(),server.close()])
  }
}
