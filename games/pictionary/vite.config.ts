import {defineConfig} from 'vite';
import {viteSingleFile} from 'vite-plugin-singlefile';

// One file, which is the web page and also the MCP App. So the App needs no other address in its security policy.
export default defineConfig({plugins:[viteSingleFile()],build:{assetsInlineLimit:10_000_000,target:'es2022'}});
