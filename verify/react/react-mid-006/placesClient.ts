// Stub of the geocoding client the snippet imports. The test replaces `searchPlaces` with a
// mock that hands out promises it settles by hand, so response order is under test control.
export interface Place {
  id: string;
  label: string;
  lat: number;
  lng: number;
}

export function searchPlaces(term: string): Promise<Place[]> {
  return Promise.reject(new Error(`placesClient stub: searchPlaces(${JSON.stringify(term)}) was not mocked`));
}
