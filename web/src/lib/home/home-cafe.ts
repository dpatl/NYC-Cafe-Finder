// Task 450 (moved by task 455): the shape of a cafe on the home page. Alone in
// its file so that client code can use it without reaching the data layer.

import type { Wish } from "../search/parse";

export interface HomeCafe {
  id: number;
  /** As shown. */
  name: string;
  /** With `address`, for matching typed words only; never shown. */
  storedName: string;
  address?: string;
  /** A neighborhood's name, else the borough's. */
  area?: string;
  latitude: number | null;
  longitude: number | null;
  workFriendly?: true;
  /** The wishes whose verdict is "yes". */
  wishes?: Wish[];
  summary?: string;
}
