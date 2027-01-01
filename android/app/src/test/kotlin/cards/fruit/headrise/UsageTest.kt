package cards.fruit.headrise

import cards.fruit.headrise.Event.Kind.HIDDEN
import cards.fruit.headrise.Event.Kind.OFF
import cards.fruit.headrise.Event.Kind.SHOWN
import org.junit.Assert.assertEquals
import org.junit.Test

class UsageTest {
    private val days = listOf(Span(0, 100), Span(100, 200))

    private fun on(at: Long, app: String, screen: String = "main") = Event(at, app, screen, SHOWN)

    private fun off(at: Long, app: String, screen: String = "main") = Event(at, app, screen, HIDDEN)

    @Test
    fun `splits what was open at midnight`() {
        val (first, second) = spent(listOf(on(90, "maps"), off(130, "maps")), days, 500, emptySet())
        assertEquals(Spent(10, mapOf("maps" to 10L)), first)
        assertEquals(Spent(30, mapOf("maps" to 30L)), second)
    }

    @Test
    fun `going from one screen of an app to the next goes on counting`() {
        val events = listOf(on(0, "chat", "list"), off(10, "chat", "list"), on(10, "chat", "one"), off(30, "chat", "one"))
        assertEquals(Spent(30, mapOf("chat" to 30L)), spent(events, days, 500, emptySet())[0])
    }

    @Test
    fun `two apps side by side are one time on the phone`() {
        val events = listOf(on(0, "a"), on(10, "b"), off(20, "a"), off(40, "b"))
        assertEquals(Spent(40, mapOf("a" to 20L, "b" to 30L)), spent(events, days, 500, emptySet())[0])
    }

    @Test
    fun `stops when the screen goes off, without the home screen`() {
        val events = listOf(on(0, "home"), off(10, "home"), on(10, "a"), Event(25, "android", "", OFF), on(50, "home"))
        assertEquals(Spent(15, mapOf("a" to 15L)), spent(events, days, 500, setOf("home"))[0])
    }

    @Test
    fun `what is still open counts until now`() {
        assertEquals(Spent(20, mapOf("a" to 20L)), spent(listOf(on(110, "a")), days, 130, emptySet())[1])
    }

    @Test
    fun `rounds to minutes`() {
        assertEquals(listOf(0, 1, 1, 2), listOf(29_999L, 30_000L, 89_999L, 90_000L).map(::minutes))
    }

    @Test
    fun `the challenge is the digest that the server makes`() {
        // As in sync/test/sync.test.ts.
        assertEquals("271a413bd339c5709fdceaec41f14f11e9fbfb5042d72d331c65f32b284cd09a", Store.challenge("ab".repeat(32)))
    }
}
