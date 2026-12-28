export interface Booking extends BookingInput {
  id: string;
  updatedAt: string;
}

export interface BookingInput {
  room: string;
  userName: string;
  meetingName?: string;
  startTime: string;
  endTime: string;
  date: string;
}

export interface RoomInfo {
  id: string;
  name: string;
  capacity: number;
}

export interface Office {
  company_name: string;
  logo_path: string | null;
  opening_time: string;
  closing_time: string;
  working_days: number[];
  timezone: string;
  language_code: string;
}

export interface CalendarData {
  office: Office;
  rooms: RoomInfo[];
  bookings: Booking[];
}
