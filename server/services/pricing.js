function calculatePrice(listing, start, end) {
  const startDate = new Date(start);
  const endDate = new Date(end);
  if (
    !Number.isFinite(startDate.getTime()) ||
    !Number.isFinite(endDate.getTime()) ||
    endDate <= startDate
  ) {
    throw new Error("End time must be after a valid start time.");
  }
  const durationHours = (endDate.getTime() - startDate.getTime()) / 3_600_000;
  const minHours = Number(listing.min_hours ?? listing.minHours ?? 1);
  const maxHours = Number(listing.max_hours ?? listing.maxHours ?? 168);
  if (durationHours < minHours)
    throw new Error(`Minimum booking duration is ${minHours} hour(s).`);
  if (durationHours > maxHours)
    throw new Error(`Maximum booking duration is ${maxHours} hour(s).`);

  const hourlyPrice = Number(listing.hourly_price ?? listing.hourlyPrice);
  if (!Number.isInteger(hourlyPrice) || hourlyPrice < 0)
    throw new Error("Listing hourly price is invalid.");
  const dailyPriceValue = listing.daily_price ?? listing.dailyPrice;
  const dailyPrice =
    dailyPriceValue === null || dailyPriceValue === undefined
      ? null
      : Number(dailyPriceValue);
  if (dailyPrice !== null && (!Number.isInteger(dailyPrice) || dailyPrice < 1))
    throw new Error("Listing daily price is invalid.");
  const billableHours = Math.ceil(durationHours);
  const dailyBlocks = dailyPrice === null ? 0 : Math.floor(billableHours / 24);
  const remainderHours =
    dailyPrice === null ? billableHours : billableHours % 24;
  const parkingFee = dailyBlocks * dailyPrice + remainderHours * hourlyPrice;
  const serviceFee = Math.round(parkingFee * 0.1);
  return {
    durationHours,
    billableHours,
    dailyBlocks,
    hourlyRemainder: remainderHours,
    parkingFee,
    serviceFee,
    totalAmount: parkingFee + serviceFee,
    hostPayout: parkingFee,
  };
}

module.exports = { calculatePrice };
