---
title: "Bounded Retries for Flaky RPCs: Budgets, Deadlines, and Idempotency"
date: "2026-12-22"
updatedAt: "2026-12-22"
category: "Systems"
excerpt: "A retry is a second request, not a recovery spell. Cap attempts, spend a shared deadline, and retry only operations whose side effects you can name."
lang: "en"
tags: ["retries", "rpc", "deadlines", "idempotency", "backoff"]
featured: false
draft: true
---

## The second request is still a request

A client calls a remote procedure. The transport times out. The first implementation wraps the call in a loop: try again, then again, until success or a large attempt count. Each attempt looks cheap in isolation. Together they multiply load on a service that may already be slow, and they can apply the same mutation twice if the first call actually succeeded after the client stopped waiting.

Retries are useful when the failure is transient and the operation can be repeated without changing its meaning. They are harmful when the client treats every error as a hint to send more work. The difference is not a library default. It is a contract: which errors are retryable, how many extra attempts the caller will spend, how long the whole operation may last, and whether the server can tolerate a duplicate.

This note treats a retry as an additional RPC with its own cost. The client owns a budget. The server owns idempotency. The network owns the uncertainty between "the request never arrived" and "the response was lost." A bounded retry policy makes those three facts visible.

## Name the failure before you retry it

Not every unsuccessful RPC should be retried. A malformed request, an authorization failure, and a missing resource will fail again if the client repeats the same call. Retrying them burns the caller's deadline and the server's capacity without changing the outcome.

Transient failures are a narrower set: connection resets, brief unavailability, and some timeout classes where the server may not have processed the call. Even then, a timeout is ambiguous. The server might still be working. A later retry can race with the original attempt.

Classify errors at the client boundary. Map transport and status codes onto a small set of decisions: succeed, fail permanently, or retry if budget remains. Do not retry on a generic "error" boolean. Log the class, the attempt number, and the remaining deadline so an operator can see whether the loop is helping or amplifying an outage.

```go
type Decision int

const (
    Succeed Decision = iota
    Fail
    Retry
)

func classify(err error, status int) Decision {
    if err == nil && status >= 200 && status < 300 {
        return Succeed
    }
    if status == 400 || status == 401 || status == 403 || status == 404 {
        return Fail
    }
    if err != nil || status == 429 || status == 503 {
        return Retry
    }
    return Fail
}
```

The mapping is an example, not a universal table. HTTP 429 can mean "retry after a delay" or "this client is over quota for the hour." The client needs the server's signal, not only the status code. A retry policy that ignores `Retry-After` will stampede the same limiter that just rejected the call.

## Bound attempts and the clock together

An attempt cap without a deadline still allows a slow dependency to hold the caller for a long time. A deadline without an attempt cap still allows a tight loop of fast failures to flood the server. Use both.

The deadline belongs to the whole operation, including backoff sleeps. Each attempt should receive the remaining time, not a fresh copy of the original timeout. Giving every try a new five-second budget can make a "five-second" call last fifteen seconds plus sleep.

```python
import random
import time

def call_with_retries(rpc, *, attempts=3, deadline_s=2.0):
    start = time.monotonic()
    last_error = None
    for attempt in range(1, attempts + 1):
        remaining = deadline_s - (time.monotonic() - start)
        if remaining <= 0:
            raise TimeoutError("retry deadline exhausted") from last_error
        try:
            return rpc(timeout=remaining)
        except TransientError as err:
            last_error = err
            if attempt == attempts:
                break
            sleep_for = min(remaining, (2 ** (attempt - 1)) * 0.05)
            sleep_for *= 0.5 + random.random()  # jitter in [0.5, 1.5)
            time.sleep(sleep_for)
    raise last_error
```

Jitter matters when many clients fail at once. Synchronized backoff produces synchronized retries. Spreading the sleep reduces the chance that recovery traffic arrives as a second spike.

The numbers above are teaching values. A production budget comes from the caller's latency SLO and the dependency's capacity, not from copying a snippet. Three attempts is already a 3x load multiplier if every client retries every failure.

## Retry only what you can repeat

A read of immutable data is usually safe to retry. A payment capture, a queue publish without a deduplication key, and an append to a log are not. If the first attempt may have committed, a retry must carry an idempotency key that the server uses to return the original result instead of applying the mutation again.

The client cannot infer idempotency from the RPC name. `CreateOrder` might be safe if the server keys on a client-generated order id. `GetOrder` might be unsafe if it also increments a view counter. Write the retry rule next to the operation's side effects.

Hedged requests are a related but different tool: the client sends a second copy before the first has failed, hoping to cut tail latency. Hedging doubles load even on the success path. It needs the same idempotency story, plus a cancellation path for the loser. Do not enable hedging as a silent default of a retry library.

## Put the budget where the fan-out lives

A user request that fans out to five downstream RPCs can retry each of them independently. If each hop allows three attempts, the worst case is not three extra calls; it is a tree of retries. Bound retries at the layer that understands the user-facing deadline. Inner clients should inherit the remaining time and a remaining attempt budget, or they should not retry at all.

Admission control and retries interact. A gateway that rejects overload with 429 or 503 is applying backpressure. Clients that retry immediately convert that signal into more load. The gateway article on bounded concurrency makes rejection visible; the client still needs a bounded, jittered retry policy or the rejection becomes a loop.

Measure retries separately from first attempts. A stable success rate can hide a rising retry rate that is keeping the dependency saturated. Track attempt counts, retryable error classes, deadline exhaustion, and duplicate-detection hits on the server. Those counters tell you whether the policy is recovering rare blips or papering over a persistent fault.

## What this policy does not claim

A bounded retry loop does not make a dependency reliable. It spends a limited amount of extra work on failures you have classified as transient, then returns the error to the caller. It does not replace timeouts, circuit breaking, or load shedding. It does not prove that a timed-out write failed. It does not authorize unbounded queues of waiting retries inside the client process.

Keep the draft policy small enough to review: classify the error, check remaining attempts and remaining time, sleep with jitter, and retry only operations whose duplicates the server can absorb. Those rules survive changes of RPC framework. The library is the easy part.
