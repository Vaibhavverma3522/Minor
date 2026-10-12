const bcrypt = require('bcryptjs');
const db = require('../db');

const listings = [
  { title: 'Godowlia Market Parking', address: 'D 48/132, Godowlia Road', pincode: '221001', lat: 25.3109, lng: 83.0056, capacity: 8, hourly: 60, covered: 0, type: 'commercial lot', surface: 'paved', amenities: ['cctv', 'attendant'], description: 'Open, staffed parking within walking distance of the market.' },
  { title: 'Assi Ghat Riverside Lot', address: 'Bhelupur Road, near Assi Ghat', pincode: '221005', lat: 25.2887, lng: 83.0063, capacity: 12, hourly: 80, covered: 0, type: 'open plot', surface: 'gravel', amenities: ['attendant'], description: 'Spacious open lot for visitors to the ghats.' },
  { title: 'Lanka Main Road Parking', address: 'Lanka Road, near BHU Gate', pincode: '221005', lat: 25.2821, lng: 82.9992, capacity: 6, hourly: 45, covered: 0, type: 'private lot', surface: 'paved', amenities: ['lighting'], description: 'Convenient paved parking near shops and the university.' },
  { title: 'Cantt Station Secure Parking', address: 'Station Road, Cantt', pincode: '221002', lat: 25.3216, lng: 82.9870, capacity: 20, hourly: 100, covered: 1, type: 'garage', surface: 'paved', amenities: ['cctv', 'attendant', 'covered'], description: 'Covered and monitored parking a short walk from the station.' },
  { title: 'Sigra Sports Complex Lot', address: 'Sports Stadium Road, Sigra', pincode: '221010', lat: 25.3170, lng: 82.9878, capacity: 10, hourly: 55, covered: 0, type: 'commercial lot', surface: 'paved', amenities: ['lighting'], description: 'Easy access to the stadium and Sigra shopping area.' },
  { title: 'BHU South Gate Driveway', address: 'Sankat Mochan Road, near BHU South Gate', pincode: '221005', lat: 25.2674, lng: 82.9913, capacity: 3, hourly: 35, covered: 1, type: 'driveway', surface: 'concrete', amenities: ['covered'], description: 'Small covered private driveway near the south campus.' },
  { title: 'Dashashwamedh Guest Parking', address: 'Meer Ghat Lane, Dashashwamedh', pincode: '221001', lat: 25.3067, lng: 83.0107, capacity: 5, hourly: 90, covered: 0, type: 'private lot', surface: 'stone', amenities: ['attendant'], description: 'Private parking for visitors to the old city and ghats.' },
  { title: 'Ravindrapuri Covered Parking', address: 'Ravindrapuri Extension', pincode: '221005', lat: 25.2857, lng: 83.0001, capacity: 7, hourly: 70, covered: 1, type: 'garage', surface: 'concrete', amenities: ['cctv', 'covered'], description: 'Covered spaces on a quiet road in Ravindrapuri.' },
  { title: 'Maldahiya Open Yard', address: 'Maldahiya Crossing, Lahurabir Road', pincode: '221002', lat: 25.3229, lng: 83.0003, capacity: 15, hourly: 50, covered: 0, type: 'open plot', surface: 'gravel', amenities: ['lighting', 'attendant'], description: 'Large yard with convenient access to Lahurabir.' },
  { title: 'Sarnath Visitor Parking', address: 'Sarnath Road, near Dhamek Stupa', pincode: '221007', lat: 25.3810, lng: 83.0227, capacity: 18, hourly: 75, covered: 0, type: 'commercial lot', surface: 'paved', amenities: ['cctv', 'attendant'], description: 'Visitor parking close to the Sarnath archaeological site.' },
  { title: 'Bhelupur Temple Side Lot', address: 'Durga Kund Road, Bhelupur', pincode: '221010', lat: 25.2895, lng: 83.0021, capacity: 9, hourly: 40, covered: 0, type: 'private lot', surface: 'paved', amenities: ['lighting'], description: 'Paved open parking near Durga Kund and local shops.' },
  { title: 'Rathyatra Shopping Parking', address: 'Rathyatra Crossing, Mahmoorganj Road', pincode: '221010', lat: 25.3045, lng: 82.9897, capacity: 11, hourly: 65, covered: 1, type: 'commercial lot', surface: 'paved', amenities: ['cctv', 'covered'], description: 'Covered spaces for nearby shopping and appointments.' },
];

function seed() {
  const insertUser = db.prepare(`INSERT INTO users (name, email, phone, password_hash, roles, verification_status)
    VALUES (@name, @email, @phone, @password_hash, @roles, 'verified')
    ON CONFLICT(email) DO UPDATE SET name = excluded.name, phone = excluded.phone`);

  const transaction = db.transaction((passwordHash) => {
    insertUser.run({ name: 'SPOTT Demo Driver', email: 'driver@spott.test', phone: '+919876543210', password_hash: passwordHash, roles: '["driver"]' });
    insertUser.run({ name: 'SPOTT Demo Host', email: 'host@spott.test', phone: '+919876543211', password_hash: passwordHash, roles: '["driver","host"]' });
    insertUser.run({ name: 'SPOTT Demo Admin', email: 'admin@spott.test', phone: '+919876543212', password_hash: passwordHash, roles: '["admin"]' });
    const hostId = db.prepare('SELECT id FROM users WHERE email = ?').get('host@spott.test').id;
    const driverId = db.prepare('SELECT id FROM users WHERE email = ?').get('driver@spott.test').id;
    const insertListing = db.prepare(`INSERT INTO listings
      (owner_id, title, property_type, description, address, city, pincode, lat, lng, capacity,
       vehicle_types, hourly_price, daily_price, min_hours, max_hours, covered, surface, amenities,
       rules, entry_instructions, status)
      VALUES (@owner_id, @title, @property_type, @description, @address, 'Varanasi', @pincode, @lat, @lng,
       @capacity, '["car","motorcycle","van"]', @hourly, NULL, 1, 168, @covered, @surface, @amenities,
       'Park within the marked area. Keep the entrance clear.', 'Show your booking confirmation to the attendant or host.', 'approved')`);
    const findListing = db.prepare('SELECT id FROM listings WHERE owner_id = ? AND title = ? AND address = ?');
    const insertRule = db.prepare('INSERT OR IGNORE INTO availability_rules (listing_id, weekday, start_time, end_time) VALUES (?, ?, ?, ?)');
    const listingIds = [];
    for (const item of listings) {
      let listing = findListing.get(hostId, item.title, item.address);
      if (!listing) {
        const result = insertListing.run({ ...item, property_type: item.type, owner_id: hostId, amenities: JSON.stringify(item.amenities) });
        listing = { id: Number(result.lastInsertRowid) };
      }
      listingIds.push(listing.id);
      for (let weekday = 0; weekday < 7; weekday += 1) insertRule.run(listing.id, weekday, '05:00', '23:00');
    }

    db.prepare(`INSERT INTO vehicles (owner_id, type, registration_number, label)
      SELECT ?, 'car', 'UP65AB1234', 'Demo car'
      WHERE NOT EXISTS (SELECT 1 FROM vehicles WHERE owner_id = ? AND label = 'Demo car')`).run(driverId, driverId);
    const vehicle = db.prepare('SELECT id FROM vehicles WHERE owner_id = ? AND label = ?').get(driverId, 'Demo car');
    const bookingExists = db.prepare('SELECT id FROM bookings WHERE listing_id = ? AND driver_id = ? LIMIT 1');
    const insertBooking = db.prepare(`INSERT INTO bookings
      (listing_id, driver_id, vehicle_id, vehicles_count, start_time, end_time, status, parking_fee, service_fee, total_amount)
      VALUES (?, ?, ?, 1, ?, ?, 'confirmed', ?, ?, ?)`);
    const insertPayment = db.prepare(`INSERT INTO payments (booking_id, amount, platform_fee, host_payout, status)
      VALUES (?, ?, ?, ?, 'paid')`);
    const sampleWindows = [
      { listingId: listingIds[0], start: new Date(Date.now() + 86_400_000).toISOString(), hours: 2, hourly: 60 },
      { listingId: listingIds[3], start: new Date(Date.now() + 2 * 86_400_000).toISOString(), hours: 3, hourly: 100 },
      { listingId: listingIds[8], start: new Date(Date.now() + 3 * 86_400_000).toISOString(), hours: 1, hourly: 50 },
    ];
    for (const sample of sampleWindows) {
      const start = sample.start;
      if (bookingExists.get(sample.listingId, driverId)) continue;
      const parking = sample.hours * sample.hourly;
      const fee = Math.round(parking * 0.1);
      const result = insertBooking.run(sample.listingId, driverId, vehicle.id, start, new Date(Date.parse(start) + sample.hours * 3_600_000).toISOString(), parking, fee, parking + fee);
      insertPayment.run(Number(result.lastInsertRowid), parking + fee, fee, parking);
    }
    return listings.length;
  });

  const passwordHash = bcrypt.hashSync('spott-demo-2026', 10);
  const count = transaction(passwordHash);
  console.log(`Seed complete: ${count} Varanasi listings and demo accounts are ready.`);
}

try {
  seed();
} catch (error) {
  console.error('Seed failed:', error.message);
  process.exitCode = 1;
} finally {
  db.close();
}
