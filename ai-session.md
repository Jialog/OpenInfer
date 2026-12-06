# AI interaction record

These two exchanges took place during OpenInfer development. The prompts are retained in the team's original Chinese. The responses are condensed in English. The checks describe the deployment at the time of each exchange.

## 1. Proving that two GPU hosts participated in one inference request

### Prompt

> 就让这两个vgpu组合成PP来进行推理服务吧

The team wanted the two vGPUs to serve one model through pipeline parallelism.

### AI Response

Earlier in the discussion the assistant had suggested assigning a VM to the web entry point and using a model API as an alternative inference path. After the team clarified the two-host requirement, it proposed a llama.cpp serving process on one VM and an RPC worker on the other. It reported that the first Inkling attempt could enumerate the devices but failed to reserve compute buffers. The first working demonstration used a smaller Qwen model split across the hosts.

### What Your Team Did With It

- We kept the two physical hosts in the main demonstration. The original proposal could have produced a convincing chat response without exercising the worker.
- We checked the engine log for pipeline parallelism and distinct model, KV and compute allocations on the local CUDA device and the remote RPC device. Seeing the worker register was insufficient evidence.
- We issued an inference request that returned `42`, then matched its request ID and answer to a PostgreSQL row. The placement log verified device participation, while the database check verified the user-facing result path. This experiment established functionality; it did not measure a speedup. [Workspace execution](server/src/pipeline.ts)

## 2. Finding the origin of a public 502 during inference

### Prompt

> [Image #1]这个太丑了！[Image #2]为什么网站突然挂了？

The screenshots showed the enrollment panel and a Cloudflare 502 page reporting an origin host error.

### AI Response

The assistant traced the request deadline through the inference stream reader. The upstream stream aborted, a Node readline interface emitted an unhandled error, and the web process exited. Its service unit was configured without automatic restart. The assistant proposed consuming the response body directly, handling stream failure within the request and enabling service restart on failure.

### What Your Team Did With It

- We used the origin service logs to distinguish a process exit from a proxy or DNS failure. The public error page alone did not establish the cause.
- We retained the stream-reader change and added two regression cases, one for disconnection during a pending read and one for a late transport error following the provider's completion marker. [Reader](server/src/inference-lines.ts) · [Regression tests](server/test/inference-lines.test.ts)
- After restoring the service, we checked the public registration-status endpoint for an HTTP 200 response. This verified the web service's recovery independently of the stream-reader tests.
