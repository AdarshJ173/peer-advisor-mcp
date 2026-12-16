import { EnvHttpProxyAgent, setGlobalDispatcher } from 'undici'

// Respect managed cloud allowlists, including when Node fetch ignores HTTPS_PROXY.
if (process.env.HTTPS_PROXY || process.env.https_proxy || process.env.HTTP_PROXY || process.env.http_proxy)
  setGlobalDispatcher(new EnvHttpProxyAgent())
