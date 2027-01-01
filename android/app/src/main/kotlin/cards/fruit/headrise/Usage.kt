package cards.fruit.headrise

/** Something that happened to a screen of an app, or to the phone's own screen. */
data class Event(val at: Long, val app: String, val screen: String, val kind: Kind) {
    enum class Kind {
        /** You can use this screen. */
        SHOWN,
        HIDDEN,
        /** The phone's screen went off, or the phone did. */
        OFF,
    }
}

data class Span(val from: Long, val until: Long)

data class Spent(val total: Long, val apps: Map<String, Long>)

/**
 * Milliseconds in front of you, for each span and app. Android's own daily sums mix days, so this counts from what
 * happened. Two apps side by side count for both, and once in the total. `ignored` is what is not an app to you, such
 * as the home screen.
 */
fun spent(events: List<Event>, spans: List<Span>, now: Long, ignored: Set<String>): List<Spent> {
    val totals = LongArray(spans.size)
    val apps = spans.map { mutableMapOf<String, Long>() }
    val shown = mutableSetOf<Pair<String, String>>()
    var since = Long.MIN_VALUE

    fun count(until: Long) {
        val open = shown.map { it.first }.filter { it !in ignored }.toSet()
        if (open.isEmpty()) return
        spans.forEachIndexed { n, span ->
            val time = minOf(until, span.until, now) - maxOf(since, span.from)
            if (time > 0) {
                totals[n] += time
                open.forEach { apps[n].merge(it, time, Long::plus) }
            }
        }
    }

    for (event in events.sortedBy { it.at }) {
        count(event.at)
        since = event.at
        when (event.kind) {
            Event.Kind.SHOWN -> shown += event.app to event.screen
            Event.Kind.HIDDEN -> shown -= event.app to event.screen
            Event.Kind.OFF -> shown.clear()
        }
    }
    count(now)
    return spans.indices.map { Spent(totals[it], apps[it]) }
}

/** Whole minutes, leaving out what was open for less than half of one. */
fun minutes(time: Long): Int = ((time + 30_000) / 60_000).toInt()
