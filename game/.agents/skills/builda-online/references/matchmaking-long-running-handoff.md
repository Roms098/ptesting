# Matchmaking: Starting Another Gameplay from a Long-Running Room

Back to [Matchmaking core guide](matchmaking-guide.md).

### Starting Another Gameplay from a Long-Running Room

Players in an MMORPG shadow world, a persistent lobby, or a looping room can create and wait on another Match Ticket; "Already in a Room" is not a reason to forbid
matchmaking. But the platform still guarantees that the same character can occupy only one Room Seat, so the author must design the handoff from the old Room to the new Room:

- Room mode: the Ticket may queue first, but it will not take part in room assembly before the old Room is finally left. The client can voluntarily leave the room right after matchmaking is tapped,
  wait for `leaveRoom` to succeed, and then keep showing matchmaking; if leaving fails, keep the old Room and allow canceling the Ticket or retrying the leave.
- Pool: the player can stay in the shadow world and wait for `RoomReady`. On receiving it, first save the Ticket/Assignment, voluntarily leave the old Room
  and wait for success, then call the SDK to connect to the new Room; if leaving fails, never connect to the new Room; retry within the remaining Confirm time or show the failure.
- If the author values simple switching more, Pool can also use "leave the old Room immediately after starting to queue". The AI should choose the timing based on the player experience the user
  confirmed, rather than fixing one on its own.
- When the Ticket is canceled or times out, if the player has not yet left the old Room, they simply stay in the original world; if they have already left, return to the lobby
  or re-enter the long-running world per the game design. You must handle cancel and RoomReady happening at the same time, the old Room's leave confirmation timing out, repeated taps, and process recovery.
- Never connect to the new Room before closing the old Room, and never just drop the network instead of voluntarily leaving; a network drop enters the reconnect grace period, and the old Seat
  remains valid.

#### Example 1: Stay in the shadow world while queueing for a normal dungeon, then switch after a match is found

The player first enters the long-running `shadow-world` and can still move, chat, and fight monsters; tapping "4-player dungeon" calls the Pool entry point, and while waiting the player
stays in the shadow world. When the Ticket reaches `RoomReady`, the client shows "Entering dungeon", saves the Ticket/Assignment, and in order:

1. Disables repeat matchmaking, teleport, and exit buttons;
2. Voluntarily leaves the shadow Room and waits for the SDK to explicitly return success;
3. Clears the old Room handle, then connects to the dungeon Room with the same RoomReady Ticket;
4. After the dungeon ends, voluntarily leaves the room, then re-enters the shadow world through the project's existing entry point.

This usually maps to `shadow-world=Room` and `dungeon-4p=Pool`. If players should stay in the world the whole time while waiting for a match, the dungeon's
`confirmTimeoutSeconds` should leave enough time for leaving and connecting, up to 60 seconds; the AI must choose based on actual project measurements and must not promise that leaving
always completes instantly. When the Ticket is canceled or times out during the waiting phase, the player is still in the shadow world and does not need to re-enter. If leaving fails after RoomReady,
never connect to the dungeon, and you can no longer cancel a Ticket that has entered the match-assembly phase; keep the error UI and wait for that Ticket's authoritative terminal state.
`ROOM_ROLE_BINDING_BUSY` means the old Seat has not been released yet and is not a signal to create a new Ticket; the client must keep the current Assignment,
finish voluntarily leaving the old Room, and then connect to the dungeon.

You can implement it with the following state machine, using the method names of the selected engine SDK:

```text
ticket = joinPool("dungeon-4p")
ready = waitTicketReady(ticket)       # keep using shadowRoom while waiting
if ready is canceled/timed out/failed:
    keep shadowRoom, end this flow

UI enters "Switching to dungeon"
leaveResult = await leaveRoom(shadowRoom)
if leaveResult failed:
    keep ready and the error stage, do not connect to the new Room
    wait for the Ticket's terminal state or let the player retry leaving under a bounded policy
else:
    shadowRoom = null
    dungeonRoom = await connectMatchedRoom(ready)
```

#### Example 2: Leave the shadow world immediately after tapping the dungeon, then match on the loading screen

If the author does not want to be bound by the 60-second switching window after the dungeon match completes, the client can voluntarily leave the shadow Room right after the Ticket is created successfully. The player
then stays on a separate matchmaking/loading screen until the Pool or Room Ticket completes. This flow makes switching simple, but after a cancel or timeout
the player is no longer in the original world; the client must return to character select, the lobby, or re-enter the shadow world as the author confirmed, and must not pretend the old Room still exists.

For an activity whose target is also Room mode, such as going from a main-city shadow line into a public activity room that keeps filling players, only this approach works:
first call `joinRoom` to create the Ticket, then voluntarily leave the shadow Room; the platform lets that Ticket take part in room assembly only after the old Seat is finally released.
Room mode has no "RoomReady first, stay in the old world, then switch last" flow.

When leaving the old Room fails and the Ticket is still `waiting`, the client can cancel the Ticket using the latest `ticket_version` and then stay in
the original world; you must handle the race between cancel and match assembly, and must not discard the Ticket just because the cancel request failed.

Confirm with the author in player language, for example:

```text
After a player taps "Match dungeon" in the open world, do you want them to keep playing in the world and enter the dungeon once the system finds teammates, or leave
the open world immediately after tapping and wait on the matchmaking screen? The first only works for Pool match assembly, and after a match is found they must leave the open world and connect to the dungeon
within an entry window of at most 60 seconds; the second also works for public activity rooms, but after a cancel or timeout you need to decide whether to return to the lobby or re-enter the open world.
```

When the author has already chosen explicitly and the existing code is consistent, the AI records the choice and implements it directly without asking again. Whichever is chosen, you must verify that the other players in the old Room
see the member leave normally, that the new Room does not overwrite the old Seat, and that failure paths never keep two usable Room handles at once.
