import { Box, Button, HStack, Image, Input, Text } from '@chakra-ui/react';
import React, { useState } from 'react';
import { JukeboxSong, JukeboxSearchResponse } from '../../../types/CoveyTownSocket';

export type JukeboxSearchProps = {
  onSearch: (query: string) => Promise<JukeboxSearchResponse>;
  onAdd: (song: JukeboxSong) => void;
  /** False when our player can't control the jukebox (someone else is host). Defaults to true. */
  canAdd?: boolean;
};

/*unused is for when the jukebox is not being interacted with. This is the default.
  searching is for the active time it is getting back the api request.
  done searching is a positive search
  not found means the search was successful but invalid, and search error means something external went wrong
*/
type SearchStatus = 'unused' | 'searching' | 'done searching' | 'not found' | 'search error';

//Shows the track duration in standard XX:XX format
function show_duration(runtime: number): string {
  const minutes = Math.floor(runtime / 60);
  const seconds = Math.floor(runtime % 60);
  return `${minutes}:${seconds.toString().padStart(2, '0')}`;
}

export default function JukeboxSearch({
  onSearch,
  onAdd,
  canAdd = true,
}: JukeboxSearchProps): JSX.Element {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<JukeboxSong[]>([]);
  const [status, setStatus] = useState<SearchStatus>('unused');

  const searching = async () => {
    if (!query.trim()) return; //Fancy way to disable accidental empty searches
    setStatus('searching');
    try {
      const resultsOfSearch = await onSearch(query.trim()); //prevents bad input and holds the input itself
      setResults(resultsOfSearch.tracklist);
      if (resultsOfSearch.tracklist.length === 0) {
        setStatus('not found'); //Not an error!! The search just didn't have anything associated with it
      } else {
        setStatus('done searching'); //This means the search was a success
      }
    } catch (error) {
      setStatus('search error'); //The idea of this state is to specify if this is an API issue, network issue, etc.
      console.log(error);
    }
  };

  return (
    <Box>
      <form
        onSubmit={e => {
          e.preventDefault();
          searching();
        }}>
        <HStack>
          <Input
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder='Search for music!'
            bg='blue.50'
          />
          <Button type='submit' isLoading={status === 'searching'}>
            Search
          </Button>
        </HStack>
      </form>

      {status === 'not found' && <Text>Sorry, no results match</Text>}
      {status === 'search error' && <Text>Please try again</Text>}

      <Box maxH='240px' overflowY='auto'>
        {results.map(song => (
          <HStack key={song.trackID} justify='space-between' mt={2}>
            <HStack>
              {song.artwork && <Image src={song.artwork} alt='' boxSize='48px' />}
              <Box>
                <Text>{song.songTitle}</Text>
                <Text fontSize='sm'>
                  {song.artistName} · {show_duration(song.duration)}
                </Text>
              </Box>
            </HStack>
            <Button size='sm' isDisabled={!canAdd} onClick={() => onAdd(song)}>
              Queue
            </Button>
          </HStack>
        ))}
      </Box>
    </Box>
  );
}
