## Audius API
The jukebox feature provides music streaming, queueing, and searching via the Audius API.
The Audius API is an open source music API that streams a variety of royalty free and artist X Audius collaboration music.
This document serves as the guide on how Covey Town intergrates the Audius API into the jukebox.
For more in depth documentation follow these links https://docs.audius.co & https://docs.audius.co/api/#description/overview
(Due to Covey Town's old versions of Node and npm we use Audius 11.0.1 whose docs may be outdate to what these links show)

## Backend <--> Frontend Connection
The Jukebox has 3 important files where frontend commands are sent to the backend
 - The JukeboxAreaWrapper, which is the React component that handles the UI
 - The JukeboxAreaController, which controls the state of the Jukebox and it's communication to the backend
 - The JukeboxArea in /townService, which has access to Audius and handles commands there

The user will interact with the Wrapper/Area UI components which call functions in the AreaController.
These functions use commands outlined in the /shared/types/CoveyTownSockets file.
These commands are sent to the JukeboxArea which handles commands and calls backend logic.

```ts
  CommandType extends JukeboxPlay ? undefined :
  CommandType extends JukeboxSearch ? { response: JukeboxSearchResponse } :
  CommandType extends JukeboxClaimHost ? undefined :
  CommandType extends JukeboxReleaseHost ? undefined :
  CommandType extends JukeboxSetVoting ? undefined :
  CommandType extends JukeboxQueue ? undefined:
  CommandType extends JukeboxPopQueue ? undefined:
  CommandType extends JukeboxVote ? undefined:
```
Functions on the backend return their associated return response which gets pushed back to the frontend.
If a command returns undefined then it is updating something about the Jukebox InteractableArea itself
i.e JukeboxPlay doesn't return anything, it simply calls Audius and updates the songURL of the Jukebox.

## Queue Feature Design
- A queue for a jukebox will be stored on the server
- Commands called from the frontend will edit the queue
- The new queue state has to be emitted to clients

# Mechanics of the Queue
Users will use the search feature to find a list of songs
Each song will have an "Add to queue" button next to it
Clicking the button will send the [JukeboxQueue] command alongside track information
 - The backend will take the track information and add it to a queue
 - When the top song ends it will call Audius to get the songUrl for the next track

# Playing music through the Queue
The adding and popping of tracks is the only way that a songURL is updated and thus the only way music is played.
When a songURL is updated an event is emitted that updates clients to the new URL through the JukeboxAreaController
which creates an Audio(songURL) and plays music

## Search Feature Design
Using shared covey town types, `JukeboxSongs` are sent back and forth between the server and client.
`JukeboxSongs` contain all relevant information about a song, such as its duration, artwork, artist, etc.
These songs are put into a queue as well as displayed after a user enters a search query.
A array of `JukeboxSongs` are sent to the frontend for display after a [JukeboxSearch] command is sent with the
relevant user string query.

## Host Feature Design
A covey town user may claim host over the Jukebox, allowing control over voting privileges and the queue.
They will be the sole user in control of adding and skipping songs and boolean variables in the JukeboxArea
are in control of which features are allowed at any given moment.

## Vote Feature Design
Users are allowed to vote on whether or not to skip a song. A majority threshold is created upon starting a vote
only using the amount of occupants currently in the area. Threshold = occupants/2 + 1
If a song is voted to be skipped it is popped from the queue and the next song is played.
IF a song is voted to NOT be skipped then it will remain in queue until it ends and cannot be voted on again.