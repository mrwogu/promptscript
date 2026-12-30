const __vite__mapDeps=(i,m=__vite__mapDeps,d=(m.f||(m.f=["_astro/mermaid.core.CmRDKUIt.js","_astro/chunk-QDWOWVBQ.DRDx02xr.js","_astro/src.B7ZY9JvJ.js","_astro/rolldown-runtime.C_36Fl_j.js","_astro/chunk-Y2CYZVJY.DsF7k-Jl.js","_astro/preload-helper.DujfdzVc.js","_astro/chunk-DUW6YSOI.DJb_c59u.js","_astro/chunk-F3AE6A5H.HfgQdhMN.js","_astro/chunk-MPYPSXSE.BpwodkP0.js","_astro/chunk-GZTWQ64R.YDvebL4o.js","_astro/chunk-DZSZGQHW.ClHkqFsU.js","_astro/chunk-J5ZVWO5B.Ddht6hlJ.js","_astro/chunk-ND7LMLKX.Cc41a7RX.js","_astro/chunk-T47YP6PS.2uFyvYuD.js","_astro/chunk-OWCVCYLK.D8A8uWSx.js","_astro/dist.-usCkNtH.js","_astro/rough.esm.BH_YAUxl.js","_astro/chunk-MDAHDJXZ.pkdHUbtr.js","_astro/line.Byv35lUY.js","_astro/array.CqbSg4U3.js","_astro/path.Cwv-xXJx.js"])))=>i.map(i=>d[i]);
import{t as e}from"./preload-helper.DujfdzVc.js";var t={},n=new Set,r=new WeakSet,i=!0,a=void 0,o=!1;function s(){let e=new WeakMap;return new IntersectionObserver((t,n)=>{for(let r of t){let t=r.target,i=e.get(t);r.isIntersecting?(i&&clearTimeout(i),e.set(t,setTimeout(()=>{n.unobserve(t),e.delete(t),c(t.href)},300))):i&&(clearTimeout(i),e.delete(t))}})}function c(e,r){e=e.replace(/#.*/,``);let i=r?.ignoreSlowConnection??!1;if(function(e,t){if(!navigator.onLine||!t&&u())return!1;try{let t=new URL(e,location.href);return location.origin===t.origin&&(location.pathname!==t.pathname||location.search!==t.search)&&!n.has(e)}catch{}return!1}(e,i)){if(n.add(e),document.createElement(`link`).relList?.supports?.(`prefetch`)){let t=document.createElement(`link`);t.rel=`prefetch`,t.setAttribute(`href`,e),document.head.append(t)}else{let n=new Headers;for(let[e,r]of Object.entries(t))n.set(e,r);fetch(e,{priority:`low`,headers:n}).catch(()=>{})}}}function l(e,t){if(e?.tagName!==`A`)return!1;let n=e.dataset.astroPrefetch;return n===`false`?!1:t===`tap`&&(n!=null||i)&&u()?!0:n==null&&i||n===``?t===a:n===t}function u(){if(`connection`in navigator){let e=navigator.connection;return!!e&&(e.saveData||/2g/.test(e.effectiveType))}return!1}function d(e){e();let t=!1;document.addEventListener(`astro:page-load`,()=>{t?e():t=!0}),new MutationObserver(t=>{for(let n of t)for(let t of n.addedNodes)if(t instanceof Element&&(t.tagName===`A`||t.querySelector?.(`a`))){e();return}}).observe(document.body,{childList:!0,subtree:!0})}var f=(...e)=>console.log(`[astro-mermaid]`,...e),p=(...e)=>console.error(`[astro-mermaid]`,...e),m=()=>document.querySelectorAll(`pre.mermaid`).length>0,h=null;async function g(){return h||=(f(`Loading mermaid.js...`),e(async()=>{let{default:e}=await import(`./mermaid.core.CmRDKUIt.js`);return{default:e}},__vite__mapDeps([0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20])).then(async({default:e})=>{let t=[];if(t&&t.length>0){f(`Registering`,t.length,`icon packs`);let n=t.map(e=>e.icons?{name:e.name,icons:e.icons}:{name:e.name,loader:()=>fetch(e.url).then(e=>e.json())});await e.registerIconPacks(n)}return e}).catch(e=>{throw p(`Failed to load mermaid:`,e),h=null,e}))}var _={startOnLoad:!1,theme:`default`},v={light:`default`,dark:`dark`};async function y(){f(`Initializing mermaid diagrams...`);let e=document.querySelectorAll(`pre.mermaid`);if(f(`Found`,e.length,`mermaid diagrams`),e.length===0)return;let t=await g(),n=_.theme;{let e=document.documentElement.getAttribute(`data-theme`),t=document.body.getAttribute(`data-theme`);n=v[e||t]||_.theme,f(`Using theme:`,n,`from`,e?`html`:`body`)}t.initialize({..._,theme:n,gitGraph:{mainBranchName:`main`,showCommitLabel:!0,showBranches:!0,rotateCommitLabel:!0}});for(let n of e){if(n.hasAttribute(`data-processed`))continue;n.hasAttribute(`data-diagram`)||n.setAttribute(`data-diagram`,n.textContent||``);let e=n.getAttribute(`data-diagram`)||``,r=`mermaid-`+Math.random().toString(36).slice(2,11);f(`Rendering diagram:`,r);try{let i=document.getElementById(r);i&&i.remove();let{svg:a}=await t.render(r,e);n.innerHTML=a,n.setAttribute(`data-processed`,`true`),f(`Successfully rendered diagram:`,r)}catch(e){p(`Mermaid rendering error for diagram:`,r,e);let t=document.createElement(`div`);t.style.cssText=`color: red; padding: 1rem; border: 1px solid red; border-radius: 0.5rem;`;let i=document.createElement(`strong`);i.textContent=`Error rendering diagram:`;let a=document.createElement(`span`);a.textContent=` `+(e.message||`Unknown error`),t.appendChild(i),t.appendChild(a),n.textContent=``,n.appendChild(t),n.setAttribute(`data-processed`,`true`)}}}m()?(f(`Mermaid diagrams detected on initial load`),y()):f(`No mermaid diagrams found on initial load`);{let e=new MutationObserver(e=>{for(let t of e)t.type===`attributes`&&t.attributeName===`data-theme`&&(document.querySelectorAll(`pre.mermaid[data-processed]`).forEach(e=>{e.removeAttribute(`data-processed`)}),y())});e.observe(document.documentElement,{attributes:!0,attributeFilter:[`data-theme`]}),e.observe(document.body,{attributes:!0,attributeFilter:[`data-theme`]})}document.addEventListener(`astro:after-swap`,()=>{f(`View transition detected`),m()&&y()});var b=document.createElement(`style`);b.textContent=`
            /* Prevent layout shifts by setting minimum height */
            pre.mermaid {
              display: flex;
              justify-content: center;
              align-items: center;
              margin: 2rem 0;
              padding: 1rem;
              background-color: transparent;
              border: none;
              overflow: auto;
              min-height: 200px; /* Prevent layout shift */
              position: relative;
            }
            
            /* Loading state with skeleton loader */
            pre.mermaid:not([data-processed]) {
              background: linear-gradient(90deg, #f0f0f0 25%, #e0e0e0 50%, #f0f0f0 75%);
              background-size: 200% 100%;
              animation: shimmer 1.5s infinite;
            }
            
            /* Dark mode skeleton loader */
            [data-theme="dark"] pre.mermaid:not([data-processed]) {
              background: linear-gradient(90deg, #2a2a2a 25%, #3a3a3a 50%, #2a2a2a 75%);
              background-size: 200% 100%;
            }
            
            @keyframes shimmer {
              0% {
                background-position: -200% 0;
              }
              100% {
                background-position: 200% 0;
              }
            }
            
            /* Show processed diagrams with smooth transition */
            pre.mermaid[data-processed] {
              animation: none;
              background: transparent;
              min-height: auto; /* Allow natural height after render */
            }
            
            /* Ensure responsive sizing for mermaid SVGs */
            pre.mermaid svg {
              max-width: 100%;
              height: auto;
            }
            
            /* Optional: Add subtle background for better visibility */
            @media (prefers-color-scheme: dark) {
              pre.mermaid[data-processed] {
                background-color: rgba(255, 255, 255, 0.02);
                border-radius: 0.5rem;
              }
            }
            
            @media (prefers-color-scheme: light) {
              pre.mermaid[data-processed] {
                background-color: rgba(0, 0, 0, 0.02);
                border-radius: 0.5rem;
              }
            }
            
            /* Respect user's color scheme preference */
            [data-theme="dark"] pre.mermaid[data-processed] {
              background-color: rgba(255, 255, 255, 0.02);
              border-radius: 0.5rem;
            }
            
            [data-theme="light"] pre.mermaid[data-processed] {
              background-color: rgba(0, 0, 0, 0.02);
              border-radius: 0.5rem;
            }
          `,document.head.appendChild(b),o||(o=!0,i??=!1,a??=`hover`,function(){for(let e of[`touchstart`,`mousedown`])document.addEventListener(e,e=>{let t=e.target.closest(`a`);l(t,`tap`)&&c(t.href,{ignoreSlowConnection:!0})},{passive:!0})}(),function(){let e;document.body.addEventListener(`focusin`,e=>{let n=e.target.closest(`a`);l(n,`hover`)&&t(n.href)},{passive:!0}),document.body.addEventListener(`focusout`,n,{passive:!0}),d(()=>{for(let e of document.getElementsByTagName(`a`))r.has(e)||l(e,`hover`)&&(r.add(e),e.addEventListener(`mouseenter`,e=>t(e.currentTarget.href),{passive:!0}),e.addEventListener(`mouseleave`,n,{passive:!0}))});function t(t){e&&clearTimeout(e),e=setTimeout(()=>{c(t)},80)}function n(){e&&=(clearTimeout(e),0)}}(),function(){let e;d(()=>{for(let t of document.getElementsByTagName(`a`))r.has(t)||l(t,`viewport`)&&(r.add(t),(e??=s()).observe(t))})}(),d(()=>{for(let e of document.getElementsByTagName(`a`))l(e,`load`)&&c(e.href)}));