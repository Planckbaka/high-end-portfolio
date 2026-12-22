---
title: "Bounded Retries for Flaky RPCs: Budgets, Idempotency, and When to Stop"
date: "2026-12-22"
updatedAt: "2026-12-22"
category: "Systems"
excerpt: "A retry policy is a contract about time, side effects, and load. Bound attempts and deadlines, retry only operations that can safely repeat, and stop before recovery traffic becomes the outage."
lang: "en"
tags: ["RPC", "retries", "timeouts", "idempotency"]
featured: false
draft: true
related: ["go-bounded-concurrency", "art-of-microservices", "redis-beyond-caching"]
---

## A retry is a second request, not a recovery spell

An RPC fails. The client waits a moment and sends the same call again. That sequence looks like resilience, but it is a second request with its own deadline, payload, and side effects. If the first attempt already committed a write, the second attempt is a duplicate. If the first attempt is still running, the second attempt is extra load. If the caller has already given up, the second attempt spends budget nobody is waiting for.

Flaky RPCs make this tempting because the failure is often transient: a dropped connection, a brief overload, a replica that restarted. Retrying can hide those blips from the user. Unbounded or poorly classified retries can also turn a short incident into a retry storm, amplify a slow dependency, and duplicate work that was never designed to repeat.

This draft treats retries as an explicit policy. It does not report production measurements, and it does not claim that a particular library default is correct for every service. The useful questions are local: which failures are retryable, how many attempts fit inside the caller's remaining time, whether the operation is safe to repeat, and what happens when every client retries at once.

## Classify the failure before choosing a delay

Not every error deserves another attempt. A malformed request, an authorization failure, and a missing resource will usually fail again. Retrying them wastes time and can look like an attack on the dependency. A timeout, a connection reset, or a documented unavailable status may be worth one or more bounded attempts, provided the operation can tolerate repetition.

The classification belongs in the client contract, not in a generic "retry on any error" wrapper. Record the RPC method, the status or transport error, and whether the first attempt may already have taken effect. A timeout after the request left the client is not the same as a failure to connect. In the first case the server may have completed the work. In the second case it likely never saw the call.

Idempotent reads are the easy case. Creating a charge, sending a message, or incrementing a counter is not. Those operations need a stable request identity and a server that can recognize a repeat. An idempotency key is useful only when its storage and the effect share a consistency boundary the server actually implements. Writing a cache marker after the effect still leaves a window where a retry can apply the effect twice.

## Bound attempts, time, and concurrency together

A retry policy has at least three limits. The attempt limit caps how many times the same logical call may be issued. The deadline caps how long the caller is willing to wait, including backoff. The concurrency or admission limit caps how many in-flight calls, including retries, the client or gateway will allow.

These limits interact. Three attempts with a one-second timeout each cannot fit in a 1.5-second caller deadline. A retry that starts after the parent context is canceled should not run. Nested services that each grant themselves a fresh timeout can exceed the original request budget even when every hop looks locally reasonable.

Backoff should consume the same overall budget. Immediate retries can help a single dropped packet. They are a poor default when the dependency is overloaded, because every client returns at once. Exponential backoff with jitter spreads recovery traffic. The jitter matters: synchronized clients that all wait the same 200 milliseconds recreate the spike they were trying to avoid.

Admission still applies during recovery. The [bounded concurrency gate](/articles/go-bounded-concurrency) rejects work that cannot enter the system. A retry loop that ignores that rejection and spins will queue load the gate was meant to refuse. Treat a capacity error as a signal to shed or delay, not as an invitation to retry without limit.

## Stop when another attempt cannot help the caller

A retry is useful only if a later success can still be delivered to someone who is waiting, and only if the extra work is cheaper than the failure it might avoid. Once the caller deadline expires, further attempts are speculative work. Once the dependency is saturated, further attempts increase the chance that healthy requests also fail.

Hedged requests are a related but distinct tool: the client may start a second attempt before the first has failed, hoping to cut tail latency. Hedging spends extra capacity on purpose. It needs the same idempotency and cancellation rules as retries, plus a policy for ignoring the slower replica once the faster one returns. Using hedges as a substitute for a missing timeout usually increases load without clarifying the contract.

Circuit breaking is another stop condition. After a dependency has failed enough times, the client can fail fast for a cooling period instead of sending doomed retries. The breaker does not repair the dependency. It protects the caller and the rest of the fleet from spending their remaining budget on a known-bad path.

## Make the retry visible in tests and traces

A policy that exists only as a library default is hard to review. Write down the retryable statuses, the maximum attempts, the backoff, the deadline source, and whether the method is idempotent. Then test the cases that matter: success on the first attempt, success after a transient failure, exhaustion of the attempt limit, cancellation during backoff, and a timeout where the server may have committed.

Traces and metrics should count attempts separately from logical calls. A dashboard that shows one successful user request can hide three downstream RPCs. Track retry rate, retry exhaustion, and deadline cancellations next to error rate. If retries rise while success stays flat, the client is spending capacity to stand still.

The same discipline applies across service boundaries. [Microservice boundaries](/articles/art-of-microservices) already require a failure table for slow, unavailable, and late responses. Retries belong in that table. [Redis coordination](/articles/redis-beyond-caching) is one place teams store idempotency markers; the marker lifetime still has to match the retry horizon.

## References

- [gRPC retry design](https://github.com/grpc/proposal/blob/master/A6-client-retries.md), for a documented client retry and hedging contract.
- [AWS exponential backoff and jitter](https://aws.amazon.com/blogs/architecture/exponential-backoff-and-jitter/), for spreading retry load.
- [Go context](https://pkg.go.dev/context), for deadline propagation that retries must respect.
- [Bounded concurrency in Go](/articles/go-bounded-concurrency).
- [Microservice boundaries](/articles/art-of-microservices).
